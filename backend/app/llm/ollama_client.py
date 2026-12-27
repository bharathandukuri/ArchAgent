import asyncio
from datetime import datetime, timezone
import json
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

import httpx

from app.config import Settings
from app.validators.spec_validator import SpecValidationError, check_ollama_response


class OllamaUnavailableError(RuntimeError):
    """Raised when Ollama cannot be reached, times out, or returns an HTTP error."""


@dataclass
class OllamaChatResult:
    data: dict[str, Any]
    prompt_tokens: int = 0
    output_tokens: int = 0
    thinking: str = ""


TokenCallback = Callable[[str], Awaitable[None]]
HeartbeatCallback = Callable[[str, int], Awaitable[None]]


class OllamaClient:
    """Async HTTP client for Ollama's /api/chat endpoint using streaming NDJSON."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.base_url = settings.ollama_base_url.rstrip("/")

    async def chat_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        json_schema: dict[str, Any],
        model: str | None = None,
        think: bool = False,
        temperature: float = 0.2,
        on_token: TokenCallback | None = None,
        on_thinking: TokenCallback | None = None,
        on_heartbeat: HeartbeatCallback | None = None,
        batch_interval_s: float = 0.1,
        heartbeat_interval_s: float = 1.0,
    ) -> OllamaChatResult:
        target_model = model or self.settings.ollama_model
        payload: dict[str, Any] = {
            "model": target_model,
            "stream": True,
            "think": think,
            "format": json_schema,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "options": {
                "num_ctx": self.settings.ollama_num_ctx,
                "temperature": temperature,
            },
        }

        content_parts: list[str] = []
        thinking_parts: list[str] = []
        final_chunk: dict[str, Any] = {}
        token_buf: list[str] = []
        thinking_buf: list[str] = []
        last_flush = time.monotonic()

        async def flush_tokens() -> None:
            nonlocal last_flush
            if token_buf and on_token is not None:
                text = "".join(token_buf)
                token_buf.clear()
                last_flush = time.monotonic()
                await on_token(text)
            if thinking_buf and on_thinking is not None:
                ttext = "".join(thinking_buf)
                thinking_buf.clear()
                last_flush = time.monotonic()
                await on_thinking(ttext)

        try:
            async with httpx.AsyncClient(timeout=self.settings.ollama_timeout_seconds) as client:
                async with client.stream("POST", f"{self.base_url}/api/chat", json=payload) as resp:
                    if resp.status_code >= 400:
                        body_bytes = await resp.aread()
                        body_text = body_bytes.decode("utf-8", errors="replace")[:200]
                        raise OllamaUnavailableError(
                            f"Ollama returned HTTP {resp.status_code} for model '{target_model}': {body_text}"
                        )

                    stream_started = time.monotonic()
                    last_activity = stream_started
                    first_token_seen = False
                    stop_hb = asyncio.Event()

                    async def _heartbeat_loop() -> None:
                        while not stop_hb.is_set():
                            try:
                                await asyncio.wait_for(stop_hb.wait(), timeout=heartbeat_interval_s)
                                return
                            except TimeoutError:
                                now = time.monotonic()
                                if on_heartbeat is not None and (now - last_activity) >= (
                                    heartbeat_interval_s * 0.85
                                ):
                                    phase = (
                                        "Waiting for next token..."
                                        if first_token_seen
                                        else "Loading model / reading prompt..."
                                    )
                                    await on_heartbeat(phase, int((now - stream_started) * 1000))

                    hb_task = (
                        asyncio.create_task(_heartbeat_loop())
                        if on_heartbeat is not None
                        else None
                    )
                    try:
                        async for raw_line in resp.aiter_lines():
                            line = raw_line.strip()
                            if not line:
                                continue
                            try:
                                chunk = json.loads(line)
                            except json.JSONDecodeError as exc:
                                raise SpecValidationError(f"Ollama returned invalid stream chunk: {exc}") from exc

                            if not isinstance(chunk, dict):
                                raise SpecValidationError("Ollama stream chunk must be an object")

                            last_activity = time.monotonic()
                            msg = chunk.get("message") or {}
                            think_delta = msg.get("thinking") or ""
                            if think_delta:
                                first_token_seen = True
                                thinking_parts.append(think_delta)
                                if on_thinking is not None:
                                    thinking_buf.append(think_delta)
                                    if time.monotonic() - last_flush >= batch_interval_s:
                                        await flush_tokens()

                            delta = msg.get("content") or ""
                            if delta:
                                first_token_seen = True
                                content_parts.append(delta)
                                if on_token is not None:
                                    token_buf.append(delta)
                                    if time.monotonic() - last_flush >= batch_interval_s:
                                        await flush_tokens()

                            final_chunk = chunk
                            if chunk.get("done") is True:
                                break
                    finally:
                        stop_hb.set()
                        if hb_task is not None:
                            hb_task.cancel()
                            try:
                                await hb_task
                            except asyncio.CancelledError:
                                pass

            await flush_tokens()
        except httpx.TimeoutException as exc:
            raise OllamaUnavailableError(
                f"Ollama request timed out after {self.settings.ollama_timeout_seconds}s "
                f"(model={target_model}, url={self.base_url})."
            ) from exc
        except httpx.ConnectError as exc:
            raise OllamaUnavailableError(
                f"Could not connect to Ollama at {self.base_url}. Ensure Ollama is running."
            ) from exc
        except httpx.HTTPStatusError as exc:
            raise OllamaUnavailableError(
                f"Ollama returned HTTP {exc.response.status_code} for model '{target_model}': "
                f"{exc.response.text[:200]}"
            ) from exc
        except httpx.RequestError as exc:
            raise OllamaUnavailableError(
                f"Ollama request failed ({self.base_url}): {exc}"
            ) from exc

        joined = "".join(content_parts)
        normalized_response = {
            "done": final_chunk.get("done", False),
            "done_reason": final_chunk.get("done_reason"),
            "message": {"content": joined},
        }
        raw_content = check_ollama_response(normalized_response)
        try:
            parsed = json.loads(raw_content)
        except json.JSONDecodeError as exc:
            raise SpecValidationError(f"Ollama returned invalid JSON: {exc}") from exc
        if not isinstance(parsed, dict):
            raise SpecValidationError("Ollama JSON output must be an object")

        return OllamaChatResult(
            data=parsed,
            prompt_tokens=int(final_chunk.get("prompt_eval_count") or 0),
            output_tokens=int(final_chunk.get("eval_count") or 0),
            thinking="".join(thinking_parts).strip(),
        )

    async def health_check(self) -> tuple[bool, list[str]]:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(f"{self.base_url}/api/tags")
                resp.raise_for_status()
                models = [m.get("name", "") for m in resp.json().get("models", [])]
                return True, models
        except Exception:
            return False, []
