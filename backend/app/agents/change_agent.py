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
        spec = payload.spec
        compact_spec = {
            "title": spec.title,
            "summary": spec.summary,
            "workload_needs": spec.workload_needs,
            "actors": spec.actors,
            "actor_shares": spec.actor_shares,
            "scale_metrics": {
                "dau": spec.scale_metrics.dau,
                "concurrent_users": spec.scale_metrics.concurrent_users,
                "avg_rps": spec.scale_metrics.avg_rps,
                "peak_rps": spec.scale_metrics.peak_rps,
                "read_write_ratio": spec.scale_metrics.read_write_ratio,
                "daily_storage_gb": spec.scale_metrics.daily_storage_gb,
                "p99_latency_ms": spec.scale_metrics.p99_latency_ms,
                "provenance": spec.scale_metrics.provenance,
            },
            "operations": [
                {"id": op.id, "name": op.name, "actor": op.actor, "kind": op.kind, "data_type": op.data_type}
                for op in spec.operations
            ],
            "hld": {
                "nodes": [
                    {
                        "id": n.id,
                        "label": n.label,
                        "kind": n.kind,
                        "technology": n.technology,
                        "layer": n.layer,
                        "justification": n.justification,
                    }
                    for n in spec.hld.nodes
                ],
                "edges": [
                    f"{e.source}->{e.target} ({e.protocol}: {e.label})"
                    for e in spec.hld.edges
                ],
            },
            "erd": [
                {
                    "table": t.name,
                    "columns": [c.name for c in t.columns],
                    "fks": [f"{fk.column}->{fk.references_table}.{fk.references_column}" for fk in t.foreign_keys],
                }
                for t in spec.erd.tables
            ],
            "lld_flows": [
                {"name": f.name, "steps": len(f.steps)}
                for f in spec.lld.sequence_flows
            ],
            "api": {
                "base_path": spec.api.base_path,
                "endpoints": [
                    {
                        "method": ep.method,
                        "path": ep.path,
                        "service_id": ep.service_id,
                        "tables_touched": ep.tables_touched,
                        "operation_ids": ep.operation_ids,
                    }
                    for ep in spec.api.endpoints
                ],
            },
        }
        return (
            f"Current ArchitectureSpec Digest:\n{json.dumps(compact_spec, separators=(',', ':'))}\n\n"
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
