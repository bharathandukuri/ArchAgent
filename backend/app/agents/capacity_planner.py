from typing import Any

from pydantic import BaseModel, Field

from app.agents.base import BaseAgent
from app.schemas.spec import OperationsSpec, WorkloadNeed
from app.validators.spec_validator import validate_operations


class CapacityPlannerInput(BaseModel):
    title: str
    summary: str
    user_prompt: str
    workload_needs: list[WorkloadNeed] = Field(default_factory=list)
    constraints: list[str] = Field(default_factory=list)
    feedback: str | None = None


class CapacityPlannerAgent(BaseAgent[CapacityPlannerInput, OperationsSpec]):
    name = "capacity_planner"
    stage = "operations"
    label = "Capacity Planner"
    max_retries = 2
    role_prompt = (
        "You are the Capacity Planner agent. "
        "Identify actors, actor_shares (fraction of DAU in (0, 1] for EACH actor so admins/interviewers/instructors "
        "reflect realistic minorities rather than 100% of DAU), and 5 to 12 core operations specific to this app. "
        "For each operation provide snake_case id, name, actor, kind ('read' or 'write'), "
        "data_type ('auth','metadata','code','mcq','text','document','media','analytics','other'), "
        "realistic calls_per_user_per_day, and realistic payload_kb (auth/mcq <= 10 KB, code <= 64 KB). "
        "Propose a domain-appropriate proposed_dau with a concise one-line proposed_dau_reason, "
        "proposed_retention_years, proposed_p99_latency_ms, and proposed_availability_sla. "
        "Do NOT compute RPS or storage totals."
    )

    def start_message(self, payload: CapacityPlannerInput) -> str:
        return "Identifying actors, actor shares, core operations, and traffic assumptions..."

    def build_user_prompt(self, payload: CapacityPlannerInput) -> str:
        base = (
            f"System: {payload.title}\n"
            f"Summary: {payload.summary}\n"
            f"Workload Needs: {payload.workload_needs}\n"
            f"Constraints: {payload.constraints}\n"
            f"Requirements: {payload.user_prompt}"
        )
        if payload.feedback:
            base += f"\n\nREVIEW FEEDBACK TO FIX:\n{payload.feedback}"
        return base

    def build_json_schema(self, payload: CapacityPlannerInput) -> dict[str, Any]:
        return OperationsSpec.model_json_schema()

    def validate_output(
        self, raw_data: dict[str, Any], payload: CapacityPlannerInput
    ) -> OperationsSpec:
        ops = OperationsSpec.model_validate(raw_data)
        validate_operations(ops)
        return ops
