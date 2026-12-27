import copy
from typing import Annotated, Literal, Union

from pydantic import BaseModel, Field

from app.schemas.spec import (
    ArchitectureSpec,
    EndpointSpec,
    HLDEdge,
    HLDNode,
    SequenceFlow,
    TableSpec,
)


class MutationError(ValueError):
    """Raised when a named entity mutation cannot be applied."""


class UpsertNodeOp(BaseModel):
    op: Literal["upsert_node"] = "upsert_node"
    node: HLDNode


class RemoveNodeOp(BaseModel):
    op: Literal["remove_node"] = "remove_node"
    node_id: str


class AddEdgeOp(BaseModel):
    op: Literal["add_edge"] = "add_edge"
    edge: HLDEdge


class RemoveEdgeOp(BaseModel):
    op: Literal["remove_edge"] = "remove_edge"
    source: str
    target: str


class UpsertTableOp(BaseModel):
    op: Literal["upsert_table"] = "upsert_table"
    table: TableSpec


class RemoveTableOp(BaseModel):
    op: Literal["remove_table"] = "remove_table"
    table_name: str


class UpsertEndpointOp(BaseModel):
    op: Literal["upsert_endpoint"] = "upsert_endpoint"
    endpoint: EndpointSpec


class RemoveEndpointOp(BaseModel):
    op: Literal["remove_endpoint"] = "remove_endpoint"
    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE"]
    path: str


class UpsertSequenceFlowOp(BaseModel):
    op: Literal["upsert_sequence_flow"] = "upsert_sequence_flow"
    flow: SequenceFlow


class RemoveSequenceFlowOp(BaseModel):
    op: Literal["remove_sequence_flow"] = "remove_sequence_flow"
    name: str


class UpdateScaleOp(BaseModel):
    op: Literal["update_scale"] = "update_scale"
    dau: int | None = None
    avg_rps: float | None = None
    peak_rps: float | None = None
    read_write_ratio: str | None = None
    avg_payload_kb: float | None = None
    retention_years: int | None = None
    p99_latency_ms: int | None = None
    availability_sla: str | None = None


MutationOp = Annotated[
    Union[
        UpsertNodeOp,
        RemoveNodeOp,
        AddEdgeOp,
        RemoveEdgeOp,
        UpsertTableOp,
        RemoveTableOp,
        UpsertEndpointOp,
        RemoveEndpointOp,
        UpsertSequenceFlowOp,
        RemoveSequenceFlowOp,
        UpdateScaleOp,
    ],
    Field(discriminator="op"),
]


class MutationBatch(BaseModel):
    change_summary: str
    operations: list[MutationOp] = Field(min_length=1)


class RefineResponsePayload(BaseModel):
    mode: Literal["modify", "qa"]
    answer: str
    mutations: MutationBatch | None = None


class ScalePlanPayload(BaseModel):
    bottleneck: str
    added_or_changed: list[str] = Field(min_length=1)
    summary: str
    mutations: MutationBatch


def apply_mutations(spec: ArchitectureSpec, batch: MutationBatch) -> ArchitectureSpec:
    """Apply named entity mutations atomically on a copy of ArchitectureSpec."""
    updated = copy.deepcopy(spec)

    for op in batch.operations:
        if isinstance(op, UpsertNodeOp):
            idx = next((i for i, n in enumerate(updated.hld.nodes) if n.id == op.node.id), None)
            if idx is not None:
                updated.hld.nodes[idx] = op.node
            else:
                updated.hld.nodes.append(op.node)

        elif isinstance(op, RemoveNodeOp):
            before = len(updated.hld.nodes)
            updated.hld.nodes = [n for n in updated.hld.nodes if n.id != op.node_id]
            if len(updated.hld.nodes) == before:
                raise MutationError(f"Node not found: {op.node_id}")
            updated.hld.edges = [
                e for e in updated.hld.edges if e.source != op.node_id and e.target != op.node_id
            ]
            cleaned_flows: list[SequenceFlow] = []
            for flow in updated.lld.sequence_flows:
                remaining_steps = [
                    s for s in flow.steps if s.from_id != op.node_id and s.to_id != op.node_id
                ]
                if remaining_steps:
                    flow.steps = remaining_steps
                    cleaned_flows.append(flow)
            updated.lld.sequence_flows = cleaned_flows
            updated.api.endpoints = [
                ep for ep in updated.api.endpoints if ep.service_id != op.node_id
            ]

        elif isinstance(op, AddEdgeOp):
            exists = any(
                e.source == op.edge.source and e.target == op.edge.target and e.label == op.edge.label
                for e in updated.hld.edges
            )
            if not exists:
                updated.hld.edges.append(op.edge)

        elif isinstance(op, RemoveEdgeOp):
            before = len(updated.hld.edges)
            updated.hld.edges = [
                e for e in updated.hld.edges if not (e.source == op.source and e.target == op.target)
            ]
            if len(updated.hld.edges) == before:
                raise MutationError(f"Edge not found: {op.source} -> {op.target}")

        elif isinstance(op, UpsertTableOp):
            idx = next((i for i, t in enumerate(updated.erd.tables) if t.name == op.table.name), None)
            if idx is not None:
                updated.erd.tables[idx] = op.table
            else:
                updated.erd.tables.append(op.table)

        elif isinstance(op, RemoveTableOp):
            before = len(updated.erd.tables)
            updated.erd.tables = [t for t in updated.erd.tables if t.name != op.table_name]
            if len(updated.erd.tables) == before:
                raise MutationError(f"Table not found: {op.table_name}")
            for table in updated.erd.tables:
                table.foreign_keys = [
                    fk for fk in table.foreign_keys if fk.references_table != op.table_name
                ]
            for ep in updated.api.endpoints:
                ep.tables_touched = [t for t in ep.tables_touched if t != op.table_name]

        elif isinstance(op, UpsertEndpointOp):
            idx = next(
                (
                    i
                    for i, ep in enumerate(updated.api.endpoints)
                    if ep.method == op.endpoint.method and ep.path == op.endpoint.path
                ),
                None,
            )
            if idx is not None:
                updated.api.endpoints[idx] = op.endpoint
            else:
                updated.api.endpoints.append(op.endpoint)

        elif isinstance(op, RemoveEndpointOp):
            before = len(updated.api.endpoints)
            updated.api.endpoints = [
                ep
                for ep in updated.api.endpoints
                if not (ep.method == op.method and ep.path == op.path)
            ]
            if len(updated.api.endpoints) == before:
                raise MutationError(f"Endpoint not found: {op.method} {op.path}")

        elif isinstance(op, UpsertSequenceFlowOp):
            idx = next(
                (i for i, f in enumerate(updated.lld.sequence_flows) if f.name == op.flow.name),
                None,
            )
            if idx is not None:
                updated.lld.sequence_flows[idx] = op.flow
            else:
                updated.lld.sequence_flows.append(op.flow)

        elif isinstance(op, RemoveSequenceFlowOp):
            before = len(updated.lld.sequence_flows)
            updated.lld.sequence_flows = [
                f for f in updated.lld.sequence_flows if f.name != op.name
            ]
            if len(updated.lld.sequence_flows) == before:
                raise MutationError(f"Sequence flow not found: {op.name}")

        elif isinstance(op, UpdateScaleOp):
            scale_data = updated.scale_metrics.model_dump()
            assumed = set(scale_data.get("assumed_fields", []))
            provenance = dict(scale_data.get("provenance", {}))
            updates = op.model_dump(exclude={"op"}, exclude_none=True)
            for field, val in updates.items():
                scale_data[field] = val
                assumed.discard(field)
                provenance[field] = "given"
            scale_data["assumed_fields"] = sorted(assumed)
            scale_data["provenance"] = provenance
            updated.scale_metrics = updated.scale_metrics.model_validate(scale_data)

    return updated
