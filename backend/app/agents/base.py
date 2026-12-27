import time
from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
from typing import Any, Generic, TypeVar

from pydantic import BaseModel, ValidationError

from app.config import Settings
from app.llm.ollama_client import OllamaClient
from app.schemas.mutations import MutationError
from app.validators.spec_validator import SpecValidationError, TruncatedResponseError

TIn = TypeVar("TIn", bound=BaseModel)
TOut = TypeVar("TOut")

EventCallback = Callable[[dict[str, Any]], Awaitable[None]]


class AgentExecutionError(RuntimeError):
    """Raised when an agent exhausts its retry limit with invalid or truncated output."""

    def __init__(self, agent_name: str, message: str) -> None:
        self.agent_name = agent_name
        super().__init__(message)


def make_stream_event(
    event_type: str,
    *,
    stage: str,
    agent: str | None = None,
    attempt: int = 1,
    **extra: Any,
) -> dict[str, Any]:
    evt: dict[str, Any] = {
        "type": event_type,
        "stage": stage,
        "attempt": attempt,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        **extra,
    }
    if agent is not None:
        evt["agent"] = agent
    return evt


class BaseAgent(Generic[TIn, TOut]):
    """Plain-Python specialised agent with dedicated schema, prompt, validator, and retry budget."""

    name: str
    stage: str
    label: str
    role_prompt: str
    max_retries: int = 2
    think: bool = False
    use_classifier_model: bool = False

    def resolve_model(
        self,
        settings: Settings,
        *,
        model_override: str | None = None,
        agent_models: dict[str, str] | None = None,
    ) -> str:
        if agent_models and self.name in agent_models and agent_models[self.name]:
            return agent_models[self.name]
        if self.name in settings.agent_models and settings.agent_models[self.name]:
            return settings.agent_models[self.name]
        if model_override:
            return model_override
        if self.use_classifier_model and settings.ollama_classifier_model:
            return settings.ollama_classifier_model
        return settings.ollama_model

    def build_user_prompt(self, payload: TIn) -> str:
        raise NotImplementedError

    def build_json_schema(self, payload: TIn) -> dict[str, Any]:
        raise NotImplementedError

    def validate_output(self, raw_data: dict[str, Any], payload: TIn) -> TOut:
        raise NotImplementedError

    def start_message(self, payload: TIn) -> str:
        return f"Running {self.label}..."

    async def run(
        self,
        client: OllamaClient,
        settings: Settings,
        payload: TIn,
        *,
        model_override: str | None = None,
        agent_models: dict[str, str] | None = None,
        on_event: EventCallback | None = None,
        round_num: int | None = None,
    ) -> TOut:
        target_model = self.resolve_model(
            settings,
            model_override=model_override,
            agent_models=agent_models,
        )
        base_prompt = self.build_user_prompt(payload)
        schema = self.build_json_schema(payload)
        prompt = base_prompt
        last_error: Exception | None = None

        async def emit(event_type: str, attempt: int, **extra: Any) -> None:
            if on_event is not None:
                payload_extra = dict(extra)
                if round_num is not None:
                    payload_extra.setdefault("review_round", round_num)
                await on_event(
                    make_stream_event(
                        event_type,
                        stage=self.stage,
                        agent=self.name,
                        attempt=attempt,
                        **payload_extra,
                    )
                )

        for attempt_idx in range(self.max_retries + 1):
            attempt = attempt_idx + 1
            started = time.monotonic()
            if attempt == 1:
                await emit(
                    "stage_start",
                    attempt,
                    message=self.start_message(payload),
                    model=target_model,
                )
            else:
                await emit(
                    "retry",
                    attempt,
                    message=f"Retrying {self.label} (attempt {attempt}) after validation error",
                    model=target_model,
                )

            async def on_token(text: str, _attempt: int = attempt) -> None:
                await emit("token", _attempt, text=text, ollama_ts=time.time())

            async def on_thinking(text: str, _attempt: int = attempt) -> None:
                await emit("thinking", _attempt, text=text, ollama_ts=time.time())

            async def on_heartbeat(phase: str, elapsed_ms: int, _attempt: int = attempt) -> None:
                await emit("heartbeat", _attempt, phase=phase, elapsed_ms=elapsed_ms)

            try:
                chat_res = await client.chat_json(
                    system_prompt=self.role_prompt,
                    user_prompt=prompt,
                    json_schema=schema,
                    model=target_model,
                    think=self.think,
                    on_token=on_token if on_event is not None else None,
                    on_thinking=on_thinking if on_event is not None else None,
                    on_heartbeat=on_heartbeat if on_event is not None else None,
                )
                validated = self.validate_output(chat_res.data, payload)
                duration_ms = int((time.monotonic() - started) * 1000)
                await emit(
                    "stage_done",
                    attempt,
                    duration_ms=duration_ms,
                    prompt_tokens=chat_res.prompt_tokens,
                    output_tokens=chat_res.output_tokens,
                    model=target_model,
                )
                return validated
            except (TruncatedResponseError, SpecValidationError, ValidationError, MutationError) as exc:
                last_error = exc
                await emit("validation_error", attempt, error=str(exc))
                if attempt_idx >= self.max_retries:
                    break
                prompt = (
                    f"{base_prompt}\n\n"
                    f"PREVIOUS ATTEMPT FAILED ({self.name}): {exc}\n"
                    "Fix the issue strictly while keeping output concise and valid."
                )

        raise AgentExecutionError(
            self.name,
            f"Agent '{self.name}' (stage '{self.stage}') failed after retries: {last_error}",
        )
