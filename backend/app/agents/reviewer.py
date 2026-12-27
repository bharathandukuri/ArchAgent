import json
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.agents.base import BaseAgent
from app.schemas.spec import ArchitectureSpec

ResponsibleAgentName = Literal[
    "capacity_planner",
    "system_architect",
    "data_modeler",
    "flow_designer",
    "api_designer",
]


class ReviewFinding(BaseModel):
    responsible_agent: ResponsibleAgentName
    issue: str = Field(min_length=5)
    severity: Literal["high", "medium"] = "high"


class ReviewReport(BaseModel):
    approved: bool = True
    findings: list[ReviewFinding] = Field(default_factory=list)


class ReviewerInput(BaseModel):
    user_prompt: str
    spec: ArchitectureSpec


class ReviewerAgent(BaseAgent[ReviewerInput, ReviewReport]):
    name = "reviewer"
    stage = "review"
    label = "Reviewer"
    max_retries = 2
    role_prompt = (
        "You are the Principal Architecture Reviewer agent. Deterministic validators have already checked schema integrity. "
        "Inspect the complete ArchitectureSpec against the user's requirements and workload needs for remaining semantic gaps: "
        "missing tables or columns for features/writes, missing failure paths in sequence flows, unrealistic actor assumptions, "
        "missing isolation/queue/sandbox components for untrusted code or long jobs, or missing endpoints. "
        "If everything is solid, set approved=true and findings=[]. "
        "Otherwise set approved=false and for each gap specify the exact responsible_agent "
        "('capacity_planner', 'system_architect', 'data_modeler', 'flow_designer', or 'api_designer') and actionable issue."
    )

    def start_message(self, payload: ReviewerInput) -> str:
        return "Reviewing complete architecture across agents for gaps..."

    def build_user_prompt(self, payload: ReviewerInput) -> str:
        summary_spec = {
            "title": payload.spec.title,
            "workload_needs": payload.spec.workload_needs,
            "actors": payload.spec.actors,
            "actor_shares": payload.spec.actor_shares,
            "operations": [op.model_dump() for op in payload.spec.operations],
            "scale_metrics": payload.spec.scale_metrics.model_dump(),
            "hld": payload.spec.hld.model_dump(),
            "erd": payload.spec.erd.model_dump(),
            "lld": payload.spec.lld.model_dump(),
            "api": {
                "base_path": payload.spec.api.base_path,
                "endpoints": [
                    {
                        "method": ep.method,
                        "path": ep.path,
                        "service_id": ep.service_id,
                        "tables_touched": ep.tables_touched,
                        "operation_ids": ep.operation_ids,
                    }
                    for ep in payload.spec.api.endpoints
                ],
            },
            "tradeoffs": payload.spec.tradeoffs,
            "risks": payload.spec.risks,
        }
        return (
            f"User Requirements:\n{payload.user_prompt}\n\n"
            f"ArchitectureSpec Summary:\n{json.dumps(summary_spec, indent=2)}"
        )

    def build_json_schema(self, payload: ReviewerInput) -> dict[str, Any]:
        return ReviewReport.model_json_schema()

    def validate_output(
        self, raw_data: dict[str, Any], payload: ReviewerInput
    ) -> ReviewReport:
        report = ReviewReport.model_validate(raw_data)
        if not report.approved and not report.findings:
            report.approved = True
        return report
