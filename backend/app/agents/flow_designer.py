import json
from typing import Any

from pydantic import BaseModel, Field

from app.agents.base import BaseAgent
from app.schemas.dynamic import build_lld_json_schema
from app.schemas.spec import HLDNode, LLDSpec, OperationSpec, WorkloadNeed
from app.validators.spec_validator import validate_lld


class FlowDesignerInput(BaseModel):
    title: str
    user_prompt: str
    nodes: list[HLDNode]
    operations: list[OperationSpec]
    workload_needs: list[WorkloadNeed] = Field(default_factory=list)
    feedback: str | None = None


class FlowDesignerAgent(BaseAgent[FlowDesignerInput, LLDSpec]):
    name = "flow_designer"
    stage = "lld"
    label = "Flow Designer"
    max_retries = 2
    role_prompt = (
        "You are the Flow Designer agent. Design 1 to 3 key Sequence Flows covering core happy paths "
        "AND critical failure/timeout/error paths. "
        "from_id and to_id MUST come strictly from the provided HLD node IDs."
    )

    def start_message(self, payload: FlowDesignerInput) -> str:
        return "Designing component sequence interactions and failure paths..."

    def build_user_prompt(self, payload: FlowDesignerInput) -> str:
        nodes_summary = json.dumps(
            [n.model_dump(include={"id", "label", "kind"}) for n in payload.nodes]
        )
        ops_json = json.dumps([op.model_dump() for op in payload.operations], indent=2)
        base = (
            f"System: {payload.title}\n"
            f"Requirements: {payload.user_prompt}\n"
            f"Workload Needs: {payload.workload_needs}\n"
            f"HLD Nodes: {nodes_summary}\n"
            f"Operations:\n{ops_json}"
        )
        if payload.feedback:
            base += f"\n\nREVIEW FEEDBACK TO FIX:\n{payload.feedback}"
        return base

    def build_json_schema(self, payload: FlowDesignerInput) -> dict[str, Any]:
        node_ids = [n.id for n in payload.nodes]
        return build_lld_json_schema(node_ids)

    def validate_output(
        self, raw_data: dict[str, Any], payload: FlowDesignerInput
    ) -> LLDSpec:
        lld = LLDSpec.model_validate(raw_data)
        valid_node_ids = {n.id for n in payload.nodes}
        validate_lld(lld, valid_node_ids)
        return lld
