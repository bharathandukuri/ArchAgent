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
from app.schemas.mutations import (
    MutationError,
    RefineResponsePayload,
    ScalePlanPayload,
    apply_mutations,
)
from app.schemas.sizing import (
    build_initial_scale_metrics,
    recalculate_spec_assumptions,
)
from app.schemas.spec import (
    APISpec,
    ArchitectureSpec,
    ERDSpec,
    HLDSpec,
    IntentClassification,
    LLDSpec,
    NarrativeSpec,
    OperationsSpec,
    ScaleMetrics,
    UserGivenScale,
)
from app.validators.spec_validator import (
    SpecValidationError,
    TruncatedResponseError,
    validate_api,
    validate_architecture_spec,
    validate_erd,
    validate_hld,
    validate_lld,
    validate_narrative,
    validate_operations,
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


@dataclass
class ScalePlanResult:
    spec: ArchitectureSpec
    bottleneck: str
    added_or_changed: list[str]
    answer: str
    change_summary: str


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
        scale_overrides: ScaleMetrics | UserGivenScale | None = None,
        model: str | None = None,
        on_event: EventCallback | None = None,
    ) -> GenerateResult:
        target_model = model or self.settings.ollama_model

        # Step 1: Scope & User-Given Numbers Extraction (no defaults invented!)
        scope: IntentClassification = await self._run_step(
            step_name="scope",
            model=self.settings.ollama_classifier_model if not model else target_model,
            think=False,
            start_message="Analyzing requirements and extracting user-provided numbers...",
            system_prompt=(
                "You are a software architecture intake analyst. "
                "Classify any software/app/system design request as intent='generate' EVEN IF NO NUMBERS ARE GIVEN. "
                "Only set intent='off_topic' if completely unrelated to software systems. "
                "In user_scale, ONLY populate fields explicitly stated by the user (including concurrent_users if stated, e.g. '500 concurrent users'); leave unmentioned fields null. "
                "Detect workload_needs from the system: 'untrusted_code' (runs user-submitted code), 'long_jobs' (async background jobs), 'file_storage' (uploads/artifacts), 'realtime' (live chat/updates)."
            ),
            user_prompt=f"<user_request>\n{user_prompt}\n</user_request>",
            json_schema=IntentClassification.model_json_schema(),
            validator=lambda d: IntentClassification.model_validate(d),
            on_event=on_event,
        )

        if scope.intent == "off_topic":
            hint = " ".join(scope.clarifying_questions) or scope.summary
            raise PipelineError(f"Cannot generate architecture: {hint}")

        # Step 2: Operations & App-Specific DAU Proposal
        def _validate_ops_dict(d: dict[str, Any]) -> OperationsSpec:
            ops = OperationsSpec.model_validate(d)
            validate_operations(ops)
            return ops

        ops_spec: OperationsSpec = await self._run_step(
            step_name="operations",
            model=target_model,
            think=False,
            start_message="Identifying actors, core operations, and application traffic profile...",
            system_prompt=(
                "Identify the actors, actor_shares (fraction of DAU in (0, 1] for EACH actor so admins/interviewers are a realistic minority, not 100% of DAU), and 5 to 12 core operations specific to this application. "
                "For each operation provide snake_case id, name, actor, kind ('read' or 'write'), realistic data_type ('auth','metadata','code','mcq','text','document','media','analytics','other'), "
                "realistic calls_per_user_per_day, and realistic payload_kb (e.g. auth/mcq <= 10 KB, code submission <= 64 KB). "
                "Also propose a realistic demo proposed_dau with a concise one-line proposed_dau_reason specific to this app's domain, "
                "plus proposed_retention_years, proposed_p99_latency_ms, and proposed_availability_sla. Do NOT compute RPS or storage totals."
            ),
            user_prompt=f"System: {scope.title}\nSummary: {scope.summary}\nWorkload Needs: {scope.workload_needs}\nRequirements: {user_prompt}",
            json_schema=OperationsSpec.model_json_schema(),
            validator=_validate_ops_dict,
            on_event=on_event,
        )

        # Deterministic Python arithmetic — user numbers always win
        if isinstance(scale_overrides, ScaleMetrics):
            effective_scale = scale_overrides
        elif isinstance(scale_overrides, UserGivenScale):
            effective_scale = build_initial_scale_metrics(scale_overrides, ops_spec)
        else:
            effective_scale = build_initial_scale_metrics(scope.user_scale, ops_spec)

        scale_context = json.dumps(effective_scale.model_dump(), indent=2)
        ops_summary = json.dumps(
            {
                "actors": ops_spec.actors,
                "operations": [op.model_dump() for op in ops_spec.operations],
            },
            indent=2,
        )
        op_ids = [op.id for op in ops_spec.operations]
        valid_op_set = set(op_ids)

        # Step 3: High-Level Design (HLD) — start simple, justify any cache/queue/replica/sandbox/worker
        def _validate_hld_dict(d: dict[str, Any]) -> HLDSpec:
            hld = HLDSpec.model_validate(d)
            validate_hld(hld, workload_needs=list(scope.workload_needs))
            return hld

        hld: HLDSpec = await self._run_step(
            step_name="hld",
            model=target_model,
            think=False,
            start_message="Designing simplest High-Level Architecture that meets current numbers...",
            system_prompt=(
                "Design the SIMPLEST High-Level Architecture (HLD) that meets the current scale numbers AND workload_needs. "
                "Start with a single API/app service and primary database unless numbers OR workload_needs require more. "
                "If workload_needs contains 'untrusted_code', you MUST include a 'queue', a 'worker', and an isolated 'sandbox' runner node. "
                "If workload_needs contains 'long_jobs', include 'queue' and 'worker'. If 'file_storage', include 'object_store'. "
                "Every cache, queue, worker, sandbox, object_store, or replica MUST state the exact number or workload need in node.justification. "
                "Every node MUST have at least one edge (no orphans), and every edge source/target must match a node id."
            ),
            user_prompt=(
                f"System: {scope.title}\nSummary: {scope.summary}\nWorkload Needs: {scope.workload_needs}\n"
                f"Requirements: {user_prompt}\nScale Metrics:\n{scale_context}\nOperations:\n{ops_summary}"
            ),
            json_schema=HLDSpec.model_json_schema(),
            validator=_validate_hld_dict,
            on_event=on_event,
        )
        node_ids = [n.id for n in hld.nodes]
        valid_node_set = set(node_ids)

        # Step 4: Database Schema (ERD)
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
                "Design a normalized relational database schema (ERD) with 2 to 10 tables supporting EVERY write and read operation (including domain data like MCQ questions/answers and test cases if present). "
                "Every table MUST have columns and at least one primary_key=true column. "
                "Multi-table schemas MUST define foreign_keys connecting related tables. "
                "NEVER put unique=true on status, type, role, kind, or non-one-to-one foreign key columns."
            ),
            user_prompt=(
                f"System: {scope.title}\nSummary: {scope.summary}\n"
                f"HLD Nodes: {', '.join(node_ids)}\nOperations:\n{ops_summary}\nScale Metrics:\n{scale_context}"
            ),
            json_schema=ERDSpec.model_json_schema(),
            validator=_validate_erd_dict,
            on_event=on_event,
        )
        table_names = [t.name for t in erd.tables]
        valid_table_set = set(table_names)

        # Step 5: Component Interactions (LLD Sequence Flows) with dynamic enum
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
                "Design 1 to 3 key Sequence Flows showing component interactions for the core operations. "
                f"from_id and to_id MUST come strictly from: {node_ids}."
            ),
            user_prompt=(
                f"System: {scope.title}\nRequirements: {user_prompt}\n"
                f"HLD Nodes: {json.dumps([n.model_dump(include={'id', 'label', 'kind'}) for n in hld.nodes])}\n"
                f"Operations:\n{ops_summary}"
            ),
            json_schema=lld_schema,
            validator=_validate_lld_dict,
            on_event=on_event,
        )

        # Step 6: API Specifications with dynamic enums for service_id, tables_touched, and operation_ids
        api_schema = build_api_json_schema(node_ids, table_names, operation_ids=op_ids)

        def _validate_api_dict(d: dict[str, Any]) -> APISpec:
            api = APISpec.model_validate(d)
            validate_api(
                api,
                valid_node_set,
                valid_table_set,
                valid_operation_ids=valid_op_set,
                operations=ops_spec.operations,
                erd=erd,
            )
            return api

        api: APISpec = await self._run_step(
            step_name="api",
            model=target_model,
            think=False,
            start_message="Generating API endpoints covering all core operations...",
            system_prompt=(
                "Design REST API endpoints covering EVERY operation in the operations list. "
                f"service_id MUST be one of {node_ids}, tables_touched items MUST be from {table_names}, "
                f"and each endpoint's operation_ids MUST list the operation IDs it implements from {op_ids}. "
                "Every single operation ID must be mapped to at least one endpoint."
            ),
            user_prompt=(
                f"System: {scope.title}\nRequirements: {user_prompt}\n"
                f"Tables: {table_names}\nServices: {node_ids}\nOperations:\n{ops_summary}"
            ),
            json_schema=api_schema,
            validator=_validate_api_dict,
            on_event=on_event,
        )

        def _validate_narrative_dict(d: dict[str, Any]) -> NarrativeSpec:
            nar = NarrativeSpec.model_validate(d)
            validate_narrative(nar.tradeoffs, nar.risks)
            return nar

        # Step 7: Architectural Trade-offs & Risks
        narrative: NarrativeSpec = await self._run_step(
            step_name="narrative",
            model=target_model,
            think=False,
            start_message="Summarizing trade-offs and failure risks...",
            system_prompt=(
                "List 2-4 concrete architectural trade-offs and 2-4 failure risks with mitigations. "
                "Each item must be a full, specific sentence explaining the trade-off or risk and mitigation (never placeholders like '...')."
            ),
            user_prompt=(
                f"System: {scope.title}\nScale: {scale_context}\n"
                f"Nodes: {node_ids}\nTables: {table_names}"
            ),
            json_schema=NarrativeSpec.model_json_schema(),
            validator=_validate_narrative_dict,
            on_event=on_event,
        )

        spec = ArchitectureSpec(
            title=scope.title,
            summary=scope.summary,
            actors=ops_spec.actors,
            actor_shares=ops_spec.actor_shares,
            workload_needs=scope.workload_needs,
            operations=ops_spec.operations,
            scale_metrics=effective_scale,
            hld=hld,
            erd=erd,
            lld=lld,
            api=api,
            tradeoffs=narrative.tradeoffs,
            risks=narrative.risks,
        )
        validate_architecture_spec(spec)
        return GenerateResult(spec=spec, missing_numbers=effective_scale.assumed_fields)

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
                "Every cache, queue, or replica node MUST include a numeric justification in node.justification. "
                "Ensure all referenced node IDs, table names, and operation_ids remain consistent and no orphan nodes remain."
            ),
            user_prompt=f"Current ArchitectureSpec:\n{spec_json}\n\nUser Query:\n{query}",
            json_schema=RefineResponsePayload.model_json_schema(),
            validator=_validate_and_apply,
            on_event=on_event,
        )

    async def plan_for_scale(
        self,
        current_spec: ArchitectureSpec,
        *,
        target_dau: int,
        label: str,
        model: str | None = None,
        on_event: EventCallback | None = None,
    ) -> ScalePlanResult:
        target_model = model or self.settings.ollama_model
        scaled_spec = recalculate_spec_assumptions(current_spec, dau=target_dau)
        old_s = current_spec.scale_metrics
        new_s = scaled_spec.scale_metrics
        spec_json = json.dumps(scaled_spec.model_dump())

        def _validate_and_apply(d: dict[str, Any]) -> ScalePlanResult:
            payload = ScalePlanPayload.model_validate(d)
            updated = apply_mutations(scaled_spec, payload.mutations)
            # Keep computed scale numbers from target_dau authoritative
            updated.scale_metrics = new_s
            validate_architecture_spec(updated)
            return ScalePlanResult(
                spec=updated,
                bottleneck=payload.bottleneck,
                added_or_changed=payload.added_or_changed,
                answer=payload.summary,
                change_summary=payload.mutations.change_summary or f"Scale plan ({label})",
            )

        return await self._run_step(
            step_name="scale_plan",
            model=target_model,
            think=False,
            start_message=f"Planning architecture for {label} ({target_dau:,} DAU, {new_s.peak_rps:,.1f} peak RPS)...",
            system_prompt=(
                "You are a principal software architect scaling an existing ArchitectureSpec to a higher target DAU. "
                "Identify the primary bottleneck at the new RPS/storage numbers, explain what components/indexes/caches/queues/replicas you add and why, "
                "and emit named entity mutations in 'mutations' to update the architecture. "
                "Every cache, queue, or replica MUST include a concrete number in node.justification. "
                "Do NOT emit update_scale (the target scale metrics are already computed)."
            ),
            user_prompt=(
                f"Scale Target: {label}\n"
                f"Before: DAU={old_s.dau:,}, avg_rps={old_s.avg_rps}, peak_rps={old_s.peak_rps}, daily_storage_gb={old_s.daily_storage_gb}\n"
                f"After: DAU={new_s.dau:,}, avg_rps={new_s.avg_rps}, peak_rps={new_s.peak_rps}, daily_storage_gb={new_s.daily_storage_gb}\n\n"
                f"Current ArchitectureSpec:\n{spec_json}"
            ),
            json_schema=ScalePlanPayload.model_json_schema(),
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
