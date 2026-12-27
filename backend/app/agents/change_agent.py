import json
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.agents.base import BaseAgent
from app.schemas.mutations import MutationBatch
from app.schemas.spec import ArchitectureSpec

AffectedAgentName = Literal[
    "capacity_planner",
    "system_architect",
    "data_modeler",
    "flow_designer",
    "api_designer",
]


class ChangeAgentOutput(BaseModel):
    mode: Literal["qa", "modify"]
    answer: str
    plan_steps: list[str] = Field(default_factory=list)
    affected_agents: list[AffectedAgentName] = Field(default_factory=list)
    mutations: MutationBatch | None = None


class ChangeAgentInput(BaseModel):
    spec: ArchitectureSpec
    query: str


class ChangeAgent(BaseAgent[ChangeAgentInput, ChangeAgentOutput]):
    name = "change_agent"
    stage = "refine"
    label = "Change Agent"
    max_retries = 2
    role_prompt = (
        "You are the Change Agent assisting with an existing ArchitectureSpec. "
        "If the user is asking a question or critique without changing the architecture, set mode='qa', "
        "fill 'answer', leave plan_steps=[], affected_agents=[], mutations=null. "
        "If the user requests a modification, set mode='modify', list concise plan_steps, "
        "and either: (A) emit surgical named operations in 'mutations' (upsert_node, remove_node, add_edge, remove_edge, "
        "upsert_table, remove_table, upsert_endpoint, remove_endpoint, upsert_sequence_flow, remove_sequence_flow, update_scale) "
        "for localized edits, OR (B) list the minimal set of 'affected_agents' to re-run "
        "('capacity_planner', 'system_architect', 'data_modeler', 'flow_designer', 'api_designer') when a whole layer needs redesign. "
        "Every cache, queue, worker, sandbox, object_store, or replica must justify itself in node.justification."
    )

    def start_message(self, payload: ChangeAgentInput) -> str:
        return "Planning architecture changes and identifying affected agents..."

    def build_user_prompt(self, payload: ChangeAgentInput) -> str:
        return (
            f"Current ArchitectureSpec:\n{json.dumps(payload.spec.model_dump())}\n\n"
            f"User Request:\n{payload.query}"
        )

    def build_json_schema(self, payload: ChangeAgentInput) -> dict[str, Any]:
        return ChangeAgentOutput.model_json_schema()

    def validate_output(
        self, raw_data: dict[str, Any], payload: ChangeAgentInput
    ) -> ChangeAgentOutput:
        out = ChangeAgentOutput.model_validate(raw_data)
        if out.mode == "modify" and out.mutations is None and not out.affected_agents:
            raise ValueError(
                "Modify mode requires either 'mutations' or non-empty 'affected_agents'"
            )
        return out
