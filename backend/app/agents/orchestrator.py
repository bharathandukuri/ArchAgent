from collections import defaultdict
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
import json
from typing import Any

from pydantic import BaseModel

from app.agents.api_designer import APIDesignerAgent, APIDesignerInput
from app.agents.base import AgentExecutionError, BaseAgent, EventCallback, make_stream_event
from app.agents.capacity_planner import CapacityPlannerAgent, CapacityPlannerInput
from app.agents.change_agent import ChangeAgent, ChangeAgentInput, ChangeAgentOutput
from app.agents.data_modeler import DataModelerAgent, DataModelerInput
from app.agents.flow_designer import FlowDesignerAgent, FlowDesignerInput
from app.agents.requirements_analyst import RequirementsAnalystAgent, RequirementsAnalystInput
from app.agents.reviewer import ReviewerAgent, ReviewerInput
from app.agents.system_architect import (
    NarrativeInput,
    NarrativeWriterAgent,
    SystemArchitectAgent,
    SystemArchitectInput,
)
from app.config import Settings
from app.llm.ollama_client import OllamaClient
from app.schemas.mutations import MutationError, ScalePlanPayload, apply_mutations
from app.schemas.sizing import (
    build_initial_scale_metrics,
    extract_user_given_scale,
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
    validate_architecture_spec,
)


class OrchestratorError(RuntimeError):
    """Raised when the multi-agent orchestrator cannot produce a valid architecture."""

    def __init__(self, message: str, *, failed_agent: str | None = None) -> None:
        self.failed_agent = failed_agent
        super().__init__(message)


@dataclass
class GenerateResult:
    spec: ArchitectureSpec
    missing_numbers: list[str]
    unresolved_findings: list[str] = field(default_factory=list)


@dataclass
class RefineResult:
    mutated: bool
    answer: str
    spec: ArchitectureSpec
    change_summary: str | None = None
    plan_steps: list[str] = field(default_factory=list)
    affected_agents: list[str] = field(default_factory=list)


@dataclass
class ScalePlanResult:
    spec: ArchitectureSpec
    bottleneck: str
    added_or_changed: list[str]
    answer: str
    change_summary: str


class _MermaidRepairOutput(BaseModel):
    repaired_code: str


class _MermaidRepairAgent(BaseAgent[_MermaidRepairOutput, _MermaidRepairOutput]):
    name = "repair_mermaid"
    stage = "repair_mermaid"
    label = "Mermaid Repair"
    max_retries = 2
    role_prompt = (
        "Fix the Mermaid diagram syntax error while preserving all nodes, participants, and relationships. "
        "Return valid Mermaid syntax only in repaired_code."
    )

    def __init__(self, code: str, error: str) -> None:
        self._code = code
        self._error = error

    def build_user_prompt(self, payload: _MermaidRepairOutput) -> str:
        return f"Mermaid Error:\n{self._error}\n\nBroken Mermaid Code:\n{self._code}"

    def build_json_schema(self, payload: _MermaidRepairOutput) -> dict[str, Any]:
        return _MermaidRepairOutput.model_json_schema()

    def validate_output(
        self, raw_data: dict[str, Any], payload: _MermaidRepairOutput
    ) -> _MermaidRepairOutput:
        return _MermaidRepairOutput.model_validate(raw_data)


class _ScalePlanAgent(BaseAgent[ArchitectureSpec, ScalePlanResult]):
    name = "scale_plan"
    stage = "scale_plan"
    label = "Scale Planner"
    max_retries = 2
    role_prompt = (
        "You are a principal software architect scaling an existing ArchitectureSpec to a higher target DAU. "
        "Identify the primary bottleneck at the new RPS/storage numbers, explain what components/indexes/caches/queues/replicas you add and why, "
        "and emit named entity mutations in 'mutations' to update the architecture. "
        "Every cache, queue, worker, sandbox, object_store, or replica MUST include a concrete number or workload need in node.justification. "
        "Do NOT emit update_scale (the target scale metrics are already computed)."
    )

    def __init__(self, old_scale: ScaleMetrics, new_scale: ScaleMetrics, label: str) -> None:
        self._old_scale = old_scale
        self._new_scale = new_scale
        self._label = label

    def start_message(self, payload: ArchitectureSpec) -> str:
        return f"Planning architecture for {self._label} ({self._new_scale.dau:,} DAU, {self._new_scale.peak_rps:,.1f} peak RPS)..."

    def build_user_prompt(self, payload: ArchitectureSpec) -> str:
        return (
            f"Scale Target: {self._label}\n"
            f"Before: DAU={self._old_scale.dau:,}, avg_rps={self._old_scale.avg_rps}, peak_rps={self._old_scale.peak_rps}, daily_storage_gb={self._old_scale.daily_storage_gb}\n"
            f"After: DAU={self._new_scale.dau:,}, avg_rps={self._new_scale.avg_rps}, peak_rps={self._new_scale.peak_rps}, daily_storage_gb={self._new_scale.daily_storage_gb}\n\n"
            f"Current ArchitectureSpec:\n{json.dumps(payload.model_dump())}"
        )

    def build_json_schema(self, payload: ArchitectureSpec) -> dict[str, Any]:
        return ScalePlanPayload.model_json_schema()

    def validate_output(
        self, raw_data: dict[str, Any], payload: ArchitectureSpec
    ) -> ScalePlanResult:
        parsed = ScalePlanPayload.model_validate(raw_data)
        updated = apply_mutations(payload, parsed.mutations)
        updated.scale_metrics = self._new_scale
        validate_architecture_spec(updated)
        return ScalePlanResult(
            spec=updated,
            bottleneck=parsed.bottleneck,
            added_or_changed=parsed.added_or_changed,
            answer=parsed.summary,
            change_summary=parsed.mutations.change_summary or f"Scale plan ({self._label})",
        )


class ArchOrchestrator:
    """Plain-Python multi-agent orchestrator coordinating specialized agents, deterministic validation, and review rounds."""

    def __init__(
        self,
        client: OllamaClient,
        settings: Settings,
        max_retries: int = 2,
        max_review_rounds: int = 2,
    ) -> None:
        self.client = client
        self.settings = settings
        self.max_retries = max_retries
        self.max_review_rounds = max_review_rounds

        self.requirements_analyst = RequirementsAnalystAgent()
        self.capacity_planner = CapacityPlannerAgent()
        self.system_architect = SystemArchitectAgent()
        self.narrative_writer = NarrativeWriterAgent()
        self.data_modeler = DataModelerAgent()
        self.flow_designer = FlowDesignerAgent()
        self.api_designer = APIDesignerAgent()
        self.reviewer = ReviewerAgent()
        self.change_agent = ChangeAgent()

        for ag in (
            self.requirements_analyst,
            self.capacity_planner,
            self.system_architect,
            self.narrative_writer,
            self.data_modeler,
            self.flow_designer,
            self.api_designer,
            self.reviewer,
            self.change_agent,
        ):
            ag.max_retries = max_retries

    async def generate(
        self,
        user_prompt: str,
        *,
        scale_overrides: ScaleMetrics | UserGivenScale | None = None,
        model: str | None = None,
        agent_models: dict[str, str] | None = None,
        on_event: EventCallback | None = None,
        checkpoint: dict[str, Any] | None = None,
        on_checkpoint: Callable[[dict[str, Any]], Awaitable[None]] | None = None,
    ) -> GenerateResult:
        state = dict(checkpoint or {})

        async def _save_ckpt(key: str, model_obj: BaseModel) -> None:
            state[key] = model_obj.model_dump(mode="json")
            if on_checkpoint is not None:
                await on_checkpoint(dict(state))

        async def _emit_resumed(stage: str, agent_name: str) -> None:
            if on_event is not None:
                await on_event(
                    make_stream_event(
                        "stage_start",
                        stage=stage,
                        agent=agent_name,
                        attempt=1,
                        message=f"Resumed {agent_name} from saved checkpoint",
                        resumed=True,
                    )
                )
                await on_event(
                    make_stream_event(
                        "stage_done",
                        stage=stage,
                        agent=agent_name,
                        attempt=1,
                        duration_ms=0,
                        prompt_tokens=0,
                        output_tokens=0,
                        resumed=True,
                    )
                )

        try:
            if "scope" in state:
                scope = IntentClassification.model_validate(state["scope"])
                await _emit_resumed("scope", "requirements_analyst")
            else:
                scope = await self.requirements_analyst.run(
                    self.client,
                    self.settings,
                    RequirementsAnalystInput(user_prompt=user_prompt),
                    model_override=model,
                    agent_models=agent_models,
                    on_event=on_event,
                )
                await _save_ckpt("scope", scope)
            if scope.intent == "off_topic":
                hint = " ".join(scope.clarifying_questions) or scope.summary
                raise OrchestratorError(
                    f"Cannot generate architecture: {hint}",
                    failed_agent="requirements_analyst",
                )

            if "ops_spec" in state:
                ops_spec = OperationsSpec.model_validate(state["ops_spec"])
                await _emit_resumed("operations", "capacity_planner")
            else:
                ops_spec = await self.capacity_planner.run(
                    self.client,
                    self.settings,
                    CapacityPlannerInput(
                        title=scope.title,
                        summary=scope.summary,
                        user_prompt=user_prompt,
                        workload_needs=list(scope.workload_needs),
                        constraints=list(scope.constraints),
                    ),
                    model_override=model,
                    agent_models=agent_models,
                    on_event=on_event,
                )
                await _save_ckpt("ops_spec", ops_spec)

            def _compute_scale(ops):
                if isinstance(scale_overrides, ScaleMetrics):
                    return scale_overrides
                if isinstance(scale_overrides, UserGivenScale):
                    return build_initial_scale_metrics(scale_overrides, ops)
                return build_initial_scale_metrics(scope.user_scale, ops)

            effective_scale = _compute_scale(ops_spec)

            if "hld" in state:
                hld = HLDSpec.model_validate(state["hld"])
                await _emit_resumed("hld", "system_architect")
            else:
                hld = await self.system_architect.run(
                    self.client,
                    self.settings,
                    SystemArchitectInput(
                        title=scope.title,
                        summary=scope.summary,
                        user_prompt=user_prompt,
                        workload_needs=list(scope.workload_needs),
                        scale_metrics=effective_scale,
                        operations=ops_spec.operations,
                        actors=ops_spec.actors,
                    ),
                    model_override=model,
                    agent_models=agent_models,
                    on_event=on_event,
                )
                await _save_ckpt("hld", hld)
            node_ids = [n.id for n in hld.nodes]

            if "erd" in state:
                erd = ERDSpec.model_validate(state["erd"])
                await _emit_resumed("erd", "data_modeler")
            else:
                erd = await self.data_modeler.run(
                    self.client,
                    self.settings,
                    DataModelerInput(
                        title=scope.title,
                        summary=scope.summary,
                        node_ids=node_ids,
                        operations=ops_spec.operations,
                        scale_metrics=effective_scale,
                        workload_needs=list(scope.workload_needs),
                    ),
                    model_override=model,
                    agent_models=agent_models,
                    on_event=on_event,
                )
                await _save_ckpt("erd", erd)
            table_names = [t.name for t in erd.tables]

            if "lld" in state:
                lld = LLDSpec.model_validate(state["lld"])
                await _emit_resumed("lld", "flow_designer")
            else:
                lld = await self.flow_designer.run(
                    self.client,
                    self.settings,
                    FlowDesignerInput(
                        title=scope.title,
                        user_prompt=user_prompt,
                        nodes=hld.nodes,
                        operations=ops_spec.operations,
                        workload_needs=list(scope.workload_needs),
                    ),
                    model_override=model,
                    agent_models=agent_models,
                    on_event=on_event,
                )
                await _save_ckpt("lld", lld)

            if "api" in state:
                api = APISpec.model_validate(state["api"])
                await _emit_resumed("api", "api_designer")
            else:
                api = await self.api_designer.run(
                    self.client,
                    self.settings,
                    APIDesignerInput(
                        title=scope.title,
                        user_prompt=user_prompt,
                        node_ids=node_ids,
                        erd=erd,
                        operations=ops_spec.operations,
                    ),
                    model_override=model,
                    agent_models=agent_models,
                    on_event=on_event,
                )
                await _save_ckpt("api", api)

            if "narrative" in state:
                narrative = NarrativeSpec.model_validate(state["narrative"])
                await _emit_resumed("narrative", "narrative")
            else:
                narrative = await self.narrative_writer.run(
                    self.client,
                    self.settings,
                    NarrativeInput(
                        title=scope.title,
                        scale_metrics=effective_scale,
                        node_ids=node_ids,
                        table_names=table_names,
                    ),
                    model_override=model,
                    agent_models=agent_models,
                    on_event=on_event,
                )
                await _save_ckpt("narrative", narrative)

            spec = ArchitectureSpec(
                title=scope.title,
                summary=scope.summary,
                actors=ops_spec.actors,
                actor_shares=ops_spec.actor_shares,
                workload_needs=list(scope.workload_needs),
                operations=ops_spec.operations,
                scale_metrics=effective_scale,
                hld=hld,
                erd=erd,
                lld=lld,
                api=api,
                tradeoffs=narrative.tradeoffs,
                risks=narrative.risks,
            )
            # Deterministic validators ALWAYS run before Reviewer
            validate_architecture_spec(spec)

            unresolved_findings: list[str] = []
            for round_num in range(1, self.max_review_rounds + 1):
                report = await self.reviewer.run(
                    self.client,
                    self.settings,
                    ReviewerInput(user_prompt=user_prompt, spec=spec),
                    model_override=model,
                    agent_models=agent_models,
                    on_event=on_event,
                    round_num=round_num,
                )
                if report.approved or not report.findings:
                    unresolved_findings = []
                    break

                unresolved_findings = [
                    f"[{f.responsible_agent}] {f.issue}" for f in report.findings
                ]
                if round_num >= self.max_review_rounds:
                    break

                grouped: dict[str, list[str]] = defaultdict(list)
                for finding in report.findings:
                    grouped[finding.responsible_agent].append(finding.issue)

                spec = await self._dispatch_agent_updates(
                    spec=spec,
                    user_prompt=user_prompt,
                    summary=scope.summary,
                    constraints=list(scope.constraints),
                    feedback_by_agent=grouped,
                    scale_overrides=scale_overrides,
                    user_scale=scope.user_scale,
                    model=model,
                    agent_models=agent_models,
                    on_event=on_event,
                    round_num=round_num,
                )
                validate_architecture_spec(spec)

            if unresolved_findings:
                spec.review_findings = unresolved_findings
                if on_event is not None:
                    await on_event(
                        make_stream_event(
                            "review_unresolved",
                            stage="review",
                            agent="reviewer",
                            attempt=self.max_review_rounds,
                            findings=unresolved_findings,
                        )
                    )

            return GenerateResult(
                spec=spec,
                missing_numbers=effective_scale.assumed_fields,
                unresolved_findings=unresolved_findings,
            )
        except AgentExecutionError as exc:
            raise OrchestratorError(str(exc), failed_agent=exc.agent_name) from exc
        except (SpecValidationError, TruncatedResponseError, MutationError) as exc:
            raise OrchestratorError(str(exc)) from exc

    async def _dispatch_agent_updates(
        self,
        *,
        spec: ArchitectureSpec,
        user_prompt: str,
        summary: str,
        constraints: list[str],
        feedback_by_agent: dict[str, list[str]],
        scale_overrides: ScaleMetrics | UserGivenScale | None = None,
        user_scale: UserGivenScale | None = None,
        model: str | None = None,
        agent_models: dict[str, str] | None = None,
        on_event: EventCallback | None = None,
        round_num: int | None = None,
    ) -> ArchitectureSpec:
        updated = spec.model_copy(deep=True)
        queue: dict[str, list[str]] = {k: list(v) for k, v in feedback_by_agent.items()}
        old_op_ids = {op.id for op in updated.operations}
        old_node_ids = {n.id for n in updated.hld.nodes}
        old_table_sig = {t.name: tuple(c.name for c in t.columns) for t in updated.erd.tables}

        if "capacity_planner" in queue:
            fb = "\n".join(queue["capacity_planner"])
            new_ops = await self.capacity_planner.run(
                self.client,
                self.settings,
                CapacityPlannerInput(
                    title=updated.title,
                    summary=summary,
                    user_prompt=user_prompt,
                    workload_needs=list(updated.workload_needs),
                    constraints=constraints,
                    feedback=fb,
                ),
                model_override=model,
                agent_models=agent_models,
                on_event=on_event,
                round_num=round_num,
            )
            updated.actors = new_ops.actors
            updated.actor_shares = new_ops.actor_shares
            updated.operations = new_ops.operations
            if isinstance(scale_overrides, ScaleMetrics):
                updated.scale_metrics = scale_overrides
            else:
                updated.scale_metrics = build_initial_scale_metrics(
                    user_scale or UserGivenScale(),
                    new_ops,
                )
            new_op_ids = {op.id for op in updated.operations}
            if new_op_ids != old_op_ids:
                queue.setdefault("data_modeler", []).append(
                    "Operations changed after Capacity Planner rerun; ensure tables cover all write operations."
                )
                queue.setdefault("api_designer", []).append(
                    "Operations changed after Capacity Planner rerun; map every operation ID to valid endpoints."
                )

        if "system_architect" in queue:
            fb = "\n".join(queue["system_architect"])
            updated.hld = await self.system_architect.run(
                self.client,
                self.settings,
                SystemArchitectInput(
                    title=updated.title,
                    summary=summary,
                    user_prompt=user_prompt,
                    workload_needs=list(updated.workload_needs),
                    scale_metrics=updated.scale_metrics,
                    operations=updated.operations,
                    actors=updated.actors,
                    feedback=fb,
                ),
                model_override=model,
                agent_models=agent_models,
                on_event=on_event,
                round_num=round_num,
            )
            new_node_ids = {n.id for n in updated.hld.nodes}
            nodes_changed = new_node_ids != old_node_ids
            has_dangling_lld = any(
                step.from_id not in new_node_ids or step.to_id not in new_node_ids
                for flow in updated.lld.sequence_flows
                for step in flow.steps
            )
            has_dangling_api = any(ep.service_id not in new_node_ids for ep in updated.api.endpoints)
            if nodes_changed or has_dangling_lld:
                queue.setdefault("flow_designer", []).append(
                    f"HLD nodes updated ({sorted(new_node_ids)}); update sequence flows to reference valid node IDs."
                )
            if nodes_changed or has_dangling_api:
                queue.setdefault("api_designer", []).append(
                    f"HLD nodes updated ({sorted(new_node_ids)}); update endpoint service_id values to valid node IDs."
                )

        node_ids = [n.id for n in updated.hld.nodes]

        if "data_modeler" in queue:
            fb = "\n".join(queue["data_modeler"])
            updated.erd = await self.data_modeler.run(
                self.client,
                self.settings,
                DataModelerInput(
                    title=updated.title,
                    summary=summary,
                    node_ids=node_ids,
                    operations=updated.operations,
                    scale_metrics=updated.scale_metrics,
                    workload_needs=list(updated.workload_needs),
                    feedback=fb,
                ),
                model_override=model,
                agent_models=agent_models,
                on_event=on_event,
                round_num=round_num,
            )
            new_table_names = {t.name for t in updated.erd.tables}
            new_table_cols = {t.name: {c.name for c in t.columns} for t in updated.erd.tables}
            table_names_changed = new_table_names != set(old_table_sig.keys())
            cols_removed = any(
                not set(old_cols).issubset(new_table_cols.get(tbl, set()))
                for tbl, old_cols in old_table_sig.items()
            )
            has_dangling_tables = any(
                tbl not in new_table_names
                for ep in updated.api.endpoints
                for tbl in ep.tables_touched
            )
            if table_names_changed or cols_removed or has_dangling_tables:
                queue.setdefault("api_designer", []).append(
                    f"ERD tables updated ({sorted(new_table_names)}); update endpoint tables_touched and operation mappings."
                )

        if "flow_designer" in queue:
            fb = "\n".join(queue["flow_designer"])
            updated.lld = await self.flow_designer.run(
                self.client,
                self.settings,
                FlowDesignerInput(
                    title=updated.title,
                    user_prompt=user_prompt,
                    nodes=updated.hld.nodes,
                    operations=updated.operations,
                    workload_needs=list(updated.workload_needs),
                    feedback=fb,
                ),
                model_override=model,
                agent_models=agent_models,
                on_event=on_event,
                round_num=round_num,
            )

        if "api_designer" in queue:
            fb = "\n".join(queue["api_designer"])
            updated.api = await self.api_designer.run(
                self.client,
                self.settings,
                APIDesignerInput(
                    title=updated.title,
                    user_prompt=user_prompt,
                    node_ids=node_ids,
                    erd=updated.erd,
                    operations=updated.operations,
                    feedback=fb,
                ),
                model_override=model,
                agent_models=agent_models,
                on_event=on_event,
                round_num=round_num,
            )

        return updated

    async def refine(
        self,
        current_spec: ArchitectureSpec,
        query: str,
        *,
        original_requirements: str | None = None,
        model: str | None = None,
        agent_models: dict[str, str] | None = None,
        on_event: EventCallback | None = None,
    ) -> RefineResult:
        try:
            plan_out: ChangeAgentOutput = await self.change_agent.run(
                self.client,
                self.settings,
                ChangeAgentInput(spec=current_spec, query=query),
                model_override=model,
                agent_models=agent_models,
                on_event=on_event,
            )
            if plan_out.mode == "qa":
                return RefineResult(
                    mutated=False,
                    answer=plan_out.answer,
                    spec=current_spec,
                )

            if on_event is not None and (plan_out.plan_steps or plan_out.affected_agents):
                await on_event(
                    make_stream_event(
                        "plan",
                        stage="refine",
                        agent="change_agent",
                        attempt=1,
                        plan_steps=plan_out.plan_steps,
                        affected_agents=list(plan_out.affected_agents),
                    )
                )

            updated = current_spec.model_copy(deep=True)
            change_summary = "Refined architecture"

            if plan_out.mutations is not None and plan_out.mutations.operations:
                updated = apply_mutations(updated, plan_out.mutations)
                change_summary = plan_out.mutations.change_summary or change_summary

            if plan_out.affected_agents and (
                plan_out.mutations is None or not plan_out.mutations.operations
            ):
                preserved_scale = extract_user_given_scale(current_spec.scale_metrics)
                base_requirements = (
                    original_requirements
                    or f"{updated.title}: {updated.summary}"
                )
                fb = {
                    ag: [
                        f"Requested change: {query}",
                        f"Plan: {'; '.join(plan_out.plan_steps) or plan_out.answer}",
                    ]
                    for ag in plan_out.affected_agents
                }
                updated = await self._dispatch_agent_updates(
                    spec=updated,
                    user_prompt=base_requirements,
                    summary=updated.summary,
                    constraints=[],
                    feedback_by_agent=fb,
                    user_scale=preserved_scale,
                    model=model,
                    agent_models=agent_models,
                    on_event=on_event,
                )
                if plan_out.plan_steps:
                    change_summary = plan_out.plan_steps[0]

            validate_architecture_spec(updated)
            return RefineResult(
                mutated=True,
                answer=plan_out.answer,
                spec=updated,
                change_summary=change_summary,
                plan_steps=plan_out.plan_steps,
                affected_agents=list(plan_out.affected_agents),
            )
        except AgentExecutionError as exc:
            raise OrchestratorError(str(exc), failed_agent=exc.agent_name) from exc
        except (SpecValidationError, TruncatedResponseError, MutationError) as exc:
            raise OrchestratorError(str(exc)) from exc

    async def plan_for_scale(
        self,
        current_spec: ArchitectureSpec,
        *,
        target_dau: int,
        label: str,
        model: str | None = None,
        agent_models: dict[str, str] | None = None,
        on_event: EventCallback | None = None,
    ) -> ScalePlanResult:
        try:
            scaled_spec = recalculate_spec_assumptions(current_spec, dau=target_dau)
            agent = _ScalePlanAgent(
                old_scale=current_spec.scale_metrics,
                new_scale=scaled_spec.scale_metrics,
                label=label,
            )
            agent.max_retries = self.max_retries
            return await agent.run(
                self.client,
                self.settings,
                scaled_spec,
                model_override=model,
                agent_models=agent_models,
                on_event=on_event,
            )
        except AgentExecutionError as exc:
            raise OrchestratorError(str(exc), failed_agent=exc.agent_name) from exc
        except (SpecValidationError, TruncatedResponseError, MutationError) as exc:
            raise OrchestratorError(str(exc)) from exc

    async def repair_mermaid(
        self,
        code: str,
        error: str,
        *,
        model: str | None = None,
    ) -> str:
        try:
            agent = _MermaidRepairAgent(code=code, error=error)
            agent.max_retries = self.max_retries
            out = await agent.run(
                self.client,
                self.settings,
                _MermaidRepairOutput(repaired_code=""),
                model_override=model,
            )
            return out.repaired_code.strip()
        except (AgentExecutionError, SpecValidationError, TruncatedResponseError) as exc:
            raise OrchestratorError(str(exc)) from exc
