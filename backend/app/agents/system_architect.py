import json
from typing import Any

from pydantic import BaseModel, Field

from app.agents.base import BaseAgent
from app.schemas.spec import HLDSpec, NarrativeSpec, OperationSpec, ScaleMetrics, WorkloadNeed
from app.validators.spec_validator import validate_hld, validate_narrative


class SystemArchitectInput(BaseModel):
    title: str
    summary: str
    user_prompt: str
    workload_needs: list[WorkloadNeed] = Field(default_factory=list)
    scale_metrics: ScaleMetrics
    operations: list[OperationSpec]
    actors: list[str] = Field(default_factory=list)
    feedback: str | None = None


class SystemArchitectAgent(BaseAgent[SystemArchitectInput, HLDSpec]):
    name = "system_architect"
    stage = "hld"
    label = "System Architect"
    max_retries = 2
    role_prompt = (
        "You are the System Architect agent. Design the SIMPLEST High-Level Architecture (HLD) that satisfies both "
        "the numeric scale metrics AND workload_needs. "
        "Use a single API/app service and primary database unless numbers OR workload_needs require splitting. "
        "If workload_needs includes 'untrusted_code', you MUST include nodes with kind='queue', kind='worker', and kind='sandbox' (isolated code runner). "
        "If workload_needs includes 'long_jobs', include kind='queue' and kind='worker'. If 'file_storage', include kind='object_store'. "
        "If 'realtime', include a realtime/pubsub/cache component. "
        "Every cache, queue, worker, sandbox, object_store, or replica MUST cite the exact number or workload need in node.justification. "
        "Every node MUST connect to at least one edge (no orphans)."
    )

    def start_message(self, payload: SystemArchitectInput) -> str:
        return "Designing HLD components with workload and numeric justifications..."

    def build_user_prompt(self, payload: SystemArchitectInput) -> str:
        ops_summary = json.dumps(
            {
                "actors": payload.actors,
                "operations": [op.model_dump() for op in payload.operations],
            },
            indent=2,
        )
        scale_context = json.dumps(payload.scale_metrics.model_dump(), indent=2)
        base = (
            f"System: {payload.title}\n"
            f"Summary: {payload.summary}\n"
            f"Workload Needs: {payload.workload_needs}\n"
            f"Requirements: {payload.user_prompt}\n"
            f"Scale Metrics:\n{scale_context}\n"
            f"Operations:\n{ops_summary}"
        )
        if payload.feedback:
            base += f"\n\nREVIEW FEEDBACK TO FIX:\n{payload.feedback}"
        return base

    def build_json_schema(self, payload: SystemArchitectInput) -> dict[str, Any]:
        return HLDSpec.model_json_schema()

    def validate_output(
        self, raw_data: dict[str, Any], payload: SystemArchitectInput
    ) -> HLDSpec:
        hld = HLDSpec.model_validate(raw_data)
        validate_hld(hld, workload_needs=list(payload.workload_needs))
        return hld


class NarrativeInput(BaseModel):
    title: str
    scale_metrics: ScaleMetrics
    node_ids: list[str]
    table_names: list[str]
    feedback: str | None = None


class NarrativeWriterAgent(BaseAgent[NarrativeInput, NarrativeSpec]):
    name = "narrative"
    stage = "narrative"
    label = "Trade-offs & Risks"
    max_retries = 2
    role_prompt = (
        "You are the System Architect summarizing concrete architectural trade-offs and failure risks with mitigations. "
        "Provide 2-4 detailed trade-offs and 2-4 detailed risks with concrete mitigations. "
        "Every item must be a full, specific 15-30 word engineering sentence naming real system components; never output placeholders or ellipses."
    )

    def start_message(self, payload: NarrativeInput) -> str:
        return "Documenting architectural trade-offs and failure risks..."

    def build_user_prompt(self, payload: NarrativeInput) -> str:
        base = (
            f"System: {payload.title}\n"
            f"Scale: {json.dumps(payload.scale_metrics.model_dump())}\n"
            f"Nodes: {payload.node_ids}\n"
            f"Tables: {payload.table_names}"
        )
        if payload.feedback:
            base += f"\n\nREVIEW FEEDBACK TO FIX:\n{payload.feedback}"
        return base

    def build_json_schema(self, payload: NarrativeInput) -> dict[str, Any]:
        return NarrativeSpec.model_json_schema()

    def validate_output(
        self, raw_data: dict[str, Any], payload: NarrativeInput
    ) -> NarrativeSpec:
        nar = NarrativeSpec.model_validate(raw_data)
        validate_narrative(nar.tradeoffs, nar.risks)
        return nar
