import json
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, ValidationError

from app.config import Settings
from app.llm.ollama_client import OllamaClient
from app.schemas.dynamic import build_api_json_schema, build_lld_json_schema
from app.schemas.mutations import MutationError, RefineResponsePayload, apply_mutations
from app.schemas.spec import (
    APISpec,
    ArchitectureSpec,
    ERDSpec,
    HLDSpec,
    IntentClassification,
    LLDSpec,
    NarrativeSpec,
    ScaleMetrics,
)
from app.validators.spec_validator import (
    SpecValidationError,
    TruncatedResponseError,
    validate_api,
    validate_architecture_spec,
    validate_erd,
    validate_hld,
    validate_lld,
)


class PipelineError(RuntimeError):
    """Raised when the generation or refinement pipeline cannot produce a valid spec."""


@dataclass
class GenerateResult:
    spec: ArchitectureSpec
    missing_numbers: list[str]


@dataclass
class RefineResult:
    mutated: bool
    answer: str
    spec: ArchitectureSpec
    change_summary: str | None = None


EventCallback = Callable[[dict[str, Any]], Awaitable[None]]


def make_stream_event(
    event_type: str,
    *,
    stage: str,
    attempt: int = 1,
    **extra: Any,
) -> dict[str, Any]:
    return {
        "type": event_type,
        "stage": stage,
        "attempt": attempt,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        **extra,
    }


class _MermaidRepairOutput(BaseModel):
    repaired_code: str


class ArchPipeline:
    """Multi-step structured generation & named-mutation refinement pipeline for local LLMs."""

    def __init__(self, client: OllamaClient, settings: Settings, max_retries: int = 2) -> None:
        self.client = client
        self.settings = settings
        self.max_retries = max_retries

    async def _run_step(
        self,
        *,
        step_name: str,
        system_prompt: str,
        user_prompt: str,
        json_schema: dict[str, Any],
        validator: Callable[[dict[str, Any]], Any],
        model: str | None = None,
        think: bool = False,
        on_event: EventCallback | None = None,
        start_message: str | None = None,
    ) -> Any:
        last_error: Exception | None = None
        prompt = user_prompt

        async def emit(event_type: str, attempt: int, **extra: Any) -> None:
            if on_event is not None:
                await on_event(make_stream_event(event_type, stage=step_name, attempt=attempt, **extra))

        for attempt_idx in range(self.max_retries + 1):
            attempt = attempt_idx + 1
            started = time.monotonic()
            if attempt == 1:
                await emit("stage_start", attempt, message=start_message or f"Running {step_name}...")
            else:
                await emit(
                    "retry",
                    attempt,
                    message=f"Retrying {step_name} (attempt {attempt}) after validation error",
                )

            async def on_token(text: str, _attempt: int = attempt) -> None:
                await emit("token", _attempt, text=text)

            try:
                chat_res = await self.client.chat_json(
                    system_prompt=system_prompt,
                    user_prompt=prompt,
                    json_schema=json_schema,
                    model=model,
                    think=think,
                    on_token=on_token if on_event is not None else None,
                )
                validated = validator(chat_res.data)
                duration_ms = int((time.monotonic() - started) * 1000)
                await emit(
                    "stage_done",
                    attempt,
                    duration_ms=duration_ms,
                    prompt_tokens=chat_res.prompt_tokens,
                    output_tokens=chat_res.output_tokens,
                )
                return validated
            except (TruncatedResponseError, SpecValidationError, ValidationError, MutationError) as exc:
                last_error = exc
                await emit("validation_error", attempt, error=str(exc))
                if attempt_idx >= self.max_retries:
                    break
                prompt = (
                    f"{user_prompt}\n\n"
                    f"PREVIOUS ATTEMPT FAILED ({step_name}): {exc}\n"
                    "Fix the issue strictly while keeping output concise and valid."
                )

        raise PipelineError(f"Step '{step_name}' failed after retries: {last_error}")

    async def generate(
        self,
        user_prompt: str,
        *,
        scale_overrides: ScaleMetrics | None = None,
        model: str | None = None,
        on_event: EventCallback | None = None,
    ) -> GenerateResult:
        target_model = model or self.settings.ollama_model

        # Step 1: Scope & Quantitative Numbers Extraction
        scope: IntentClassification = await self._run_step(
            step_name="scope",
            model=self.settings.ollama_classifier_model if not model else target_model,
            think=False,
            start_message="Analyzing requirements and extracting scale numbers...",
            system_prompt=(
                "You are a software architecture intake analyst. "
                "Classify whether the user request is a software system design request ('generate'), "
                "or 'off_topic' if unrelated to software architecture. "
                "Extract quantitative scale numbers (dau, avg_rps, peak_rps, read_write_ratio, "
                "avg_payload_kb, retention_years, p99_latency_ms, availability_sla). "
                "For any missing numbers, supply realistic engineering defaults and list those field names in assumed_fields and missing_numbers."
            ),
            user_prompt=f"<user_request>\n{user_prompt}\n</user_request>",
            json_schema=IntentClassification.model_json_schema(),
            validator=lambda d: IntentClassification.model_validate(d),
            on_event=on_event,
        )

        if scope.intent in ("off_topic", "clarify"):
            hint = " ".join(scope.clarifying_questions) or scope.summary
            raise PipelineError(f"Cannot generate architecture: {hint}")

        effective_scale = scale_overrides or scope.scale_metrics
        scale_context = json.dumps(effective_scale.model_dump(), indent=2)

        # Step 2: High-Level Design (HLD)
        def _validate_hld_dict(d: dict[str, Any]) -> HLDSpec:
            hld = HLDSpec.model_validate(d)
            validate_hld(hld)
            return hld

        hld: HLDSpec = await self._run_step(
            step_name="hld",
            model=target_model,
            think=False,
            start_message="Designing High-Level Architecture (services, stores, edges)...",
            system_prompt=(
                "Design a High-Level Architecture (HLD). "
                "Include between 3 and 15 nodes across layers (edge, compute, async, data, external). "
                "Every node MUST have at least one edge (no orphans), and every edge source/target must match a node id. "
                "Use concise snake_case node IDs."
            ),
            user_prompt=(
                f"System: {scope.title}\nSummary: {scope.summary}\n"
                f"Requirements: {user_prompt}\nScale Metrics:\n{scale_context}"
            ),
            json_schema=HLDSpec.model_json_schema(),
            validator=_validate_hld_dict,
            on_event=on_event,
        )
        node_ids = [n.id for n in hld.nodes]
        valid_node_set = set(node_ids)

        # Step 3: Database Schema (ERD)
        def _validate_erd_dict(d: dict[str, Any]) -> ERDSpec:
            erd = ERDSpec.model_validate(d)
            validate_erd(erd)
            return erd

        erd: ERDSpec = await self._run_step(
            step_name="erd",
            model=target_model,
            think=False,
            start_message="Modeling PostgreSQL Entity-Relationship Schema...",
            system_prompt=(
                "Design a normalized relational database schema (ERD) with 2 to 10 tables. "
                "Every table MUST have columns and at least one primary_key=true column. "
                "All foreign_keys must reference existing tables and columns."
            ),
            user_prompt=(
                f"System: {scope.title}\nSummary: {scope.summary}\n"
                f"HLD Nodes: {', '.join(node_ids)}\nScale Metrics:\n{scale_context}"
            ),
            json_schema=ERDSpec.model_json_schema(),
            validator=_validate_erd_dict,
            on_event=on_event,
        )
        table_names = [t.name for t in erd.tables]
        valid_table_set = set(table_names)

        # Step 4: Component Interactions (LLD Sequence Flows) with dynamic enum
        lld_schema = build_lld_json_schema(node_ids)

        def _validate_lld_dict(d: dict[str, Any]) -> LLDSpec:
            lld = LLDSpec.model_validate(d)
            validate_lld(lld, valid_node_set)
            return lld

        lld: LLDSpec = await self._run_step(
            step_name="lld",
            model=target_model,
            think=False,
            start_message="Generating sequence interaction flows...",
            system_prompt=(
                "Design 1 to 3 key Sequence Flows showing component interactions. "
                f"from_id and to_id MUST come strictly from: {node_ids}."
            ),
            user_prompt=(
                f"System: {scope.title}\nRequirements: {user_prompt}\n"
                f"HLD Nodes: {json.dumps([n.model_dump(include={'id', 'label', 'kind'}) for n in hld.nodes])}"
            ),
            json_schema=lld_schema,
            validator=_validate_lld_dict,
            on_event=on_event,
        )

        # Step 5: API Specifications with dynamic enums
        api_schema = build_api_json_schema(node_ids, table_names)

        def _validate_api_dict(d: dict[str, Any]) -> APISpec:
            api = APISpec.model_validate(d)
            validate_api(api, valid_node_set, valid_table_set)
            return api

        api: APISpec = await self._run_step(
            step_name="api",
            model=target_model,
            think=False,
            start_message="Generating API endpoint specifications...",
            system_prompt=(
                "Design REST API endpoints for the system. "
                f"service_id MUST be one of {node_ids} and tables_touched items MUST be from {table_names}."
            ),
            user_prompt=(
                f"System: {scope.title}\nRequirements: {user_prompt}\n"
                f"Tables: {table_names}\nServices: {node_ids}"
            ),
            json_schema=api_schema,
            validator=_validate_api_dict,
            on_event=on_event,
        )

        # Step 6: Architectural Trade-offs & Risks
        narrative: NarrativeSpec = await self._run_step(
            step_name="narrative",
            model=target_model,
            think=False,
            start_message="Summarizing trade-offs and failure risks...",
            system_prompt="List 2-4 concrete architectural trade-offs and 2-4 failure risks with mitigations.",
            user_prompt=(
                f"System: {scope.title}\nScale: {scale_context}\n"
                f"Nodes: {node_ids}\nTables: {table_names}"
            ),
            json_schema=NarrativeSpec.model_json_schema(),
            validator=lambda d: NarrativeSpec.model_validate(d),
            on_event=on_event,
        )

        spec = ArchitectureSpec(
            title=scope.title,
            summary=scope.summary,
            scale_metrics=effective_scale,
            hld=hld,
            erd=erd,
            lld=lld,
            api=api,
            tradeoffs=narrative.tradeoffs,
            risks=narrative.risks,
        )
        validate_architecture_spec(spec)
        return GenerateResult(spec=spec, missing_numbers=scope.missing_numbers)

    async def refine(
        self,
        current_spec: ArchitectureSpec,
        query: str,
        *,
        model: str | None = None,
        on_event: EventCallback | None = None,
    ) -> RefineResult:
        target_model = model or self.settings.ollama_model
        spec_json = json.dumps(current_spec.model_dump())

        def _validate_and_apply(d: dict[str, Any]) -> RefineResult:
            payload = RefineResponsePayload.model_validate(d)
            if payload.mode == "qa":
                return RefineResult(mutated=False, answer=payload.answer, spec=current_spec)
            if payload.mutations is None:
                raise SpecValidationError("Modify mode requires a non-null 'mutations' batch")
            updated = apply_mutations(current_spec, payload.mutations)
            validate_architecture_spec(updated)
            return RefineResult(
                mutated=True,
                answer=payload.answer,
                spec=updated,
                change_summary=payload.mutations.change_summary,
            )

        return await self._run_step(
            step_name="refine",
            model=target_model,
            think=False,
            start_message="Evaluating query against current architecture...",
            system_prompt=(
                "You are a software architect assisting with an existing ArchitectureSpec. "
                "If the user asks a question, critique, or explanation without changing the design, set mode='qa' and provide 'answer' with mutations=null. "
                "If the user requests a change (adding services, tables, endpoints, or changing scale numbers), set mode='modify' and emit named entity operations in 'mutations' (upsert_node, remove_node, add_edge, remove_edge, upsert_table, remove_table, upsert_endpoint, remove_endpoint, upsert_sequence_flow, remove_sequence_flow, update_scale). "
                "Ensure all referenced node IDs and table names remain consistent and no orphan nodes remain."
            ),
            user_prompt=f"Current ArchitectureSpec:\n{spec_json}\n\nUser Query:\n{query}",
            json_schema=RefineResponsePayload.model_json_schema(),
            validator=_validate_and_apply,
            on_event=on_event,
        )

    async def repair_mermaid(
        self,
        code: str,
        error: str,
        *,
        model: str | None = None,
    ) -> str:
        target_model = model or self.settings.ollama_model
        result: _MermaidRepairOutput = await self._run_step(
            step_name="repair_mermaid",
            model=target_model,
            think=False,
            system_prompt=(
                "Fix the Mermaid diagram syntax error while preserving all nodes, participants, and relationships. "
                "Return valid Mermaid syntax only in repaired_code."
            ),
            user_prompt=f"Mermaid Error:\n{error}\n\nBroken Mermaid Code:\n{code}",
            json_schema=_MermaidRepairOutput.model_json_schema(),
            validator=lambda d: _MermaidRepairOutput.model_validate(d),
        )
        return result.repaired_code.strip()
