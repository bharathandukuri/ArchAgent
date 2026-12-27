import json
from typing import Any

import httpx

from app.config import Settings
from app.validators.spec_validator import SpecValidationError, check_ollama_response


class OllamaUnavailableError(RuntimeError):
    """Raised when Ollama cannot be reached, times out, or returns an HTTP error."""


class OllamaClient:
    """Thin async HTTP client for Ollama's /api/chat structured JSON endpoint."""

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
    ) -> dict[str, Any]:
        target_model = model or self.settings.ollama_model
        payload: dict[str, Any] = {
            "model": target_model,
            "stream": False,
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

        try:
            async with httpx.AsyncClient(timeout=self.settings.ollama_timeout_seconds) as client:
                resp = await client.post(f"{self.base_url}/api/chat", json=payload)
                resp.raise_for_status()
                data = resp.json()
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

        raw_content = check_ollama_response(data)
        try:
            parsed = json.loads(raw_content)
        except json.JSONDecodeError as exc:
            raise SpecValidationError(f"Ollama returned invalid JSON: {exc}") from exc
        if not isinstance(parsed, dict):
            raise SpecValidationError("Ollama JSON output must be an object")
        return parsed

    async def health_check(self) -> tuple[bool, list[str]]:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(f"{self.base_url}/api/tags")
                resp.raise_for_status()
                models = [m.get("name", "") for m in resp.json().get("models", [])]
                return True, models
        except Exception:
            return False, []
