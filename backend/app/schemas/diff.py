from pydantic import BaseModel, Field

from app.schemas.spec import ArchitectureSpec


class SpecDiff(BaseModel):
    added_nodes: list[str] = Field(default_factory=list)
    changed_nodes: list[str] = Field(default_factory=list)
    removed_nodes: list[str] = Field(default_factory=list)
    added_tables: list[str] = Field(default_factory=list)
    changed_tables: list[str] = Field(default_factory=list)
    removed_tables: list[str] = Field(default_factory=list)
    added_endpoints: list[str] = Field(default_factory=list)
    changed_endpoints: list[str] = Field(default_factory=list)
    removed_endpoints: list[str] = Field(default_factory=list)
    scale_changes: list[str] = Field(default_factory=list)


def compute_spec_diff(before: ArchitectureSpec, after: ArchitectureSpec) -> SpecDiff:
    """Compute a deterministic item-level diff between two ArchitectureSpec snapshots."""
    b_nodes = {n.id: n.model_dump() for n in before.hld.nodes}
    a_nodes = {n.id: n.model_dump() for n in after.hld.nodes}
    added_nodes = sorted(k for k in a_nodes if k not in b_nodes)
    removed_nodes = sorted(k for k in b_nodes if k not in a_nodes)
    changed_nodes = sorted(k for k in a_nodes if k in b_nodes and a_nodes[k] != b_nodes[k])

    b_tables = {t.name: t.model_dump() for t in before.erd.tables}
    a_tables = {t.name: t.model_dump() for t in after.erd.tables}
    added_tables = sorted(k for k in a_tables if k not in b_tables)
    removed_tables = sorted(k for k in b_tables if k not in a_tables)
    changed_tables = sorted(k for k in a_tables if k in b_tables and a_tables[k] != b_tables[k])

    def _ep_key(ep_dict: dict) -> str:
        return f"{ep_dict['method']} {ep_dict['path']}"

    b_eps = {_ep_key(ep.model_dump()): ep.model_dump() for ep in before.api.endpoints}
    a_eps = {_ep_key(ep.model_dump()): ep.model_dump() for ep in after.api.endpoints}
    added_endpoints = sorted(k for k in a_eps if k not in b_eps)
    removed_endpoints = sorted(k for k in b_eps if k not in a_eps)
    changed_endpoints = sorted(k for k in a_eps if k in b_eps and a_eps[k] != b_eps[k])

    scale_changes: list[str] = []
    bs = before.scale_metrics
    as_ = after.scale_metrics
    for field in ("dau", "avg_rps", "peak_rps", "read_write_ratio", "daily_storage_gb", "retention_years", "p99_latency_ms"):
        bv = getattr(bs, field)
        av = getattr(as_, field)
        if bv != av:
            scale_changes.append(f"{field}: {bv} -> {av}")

    return SpecDiff(
        added_nodes=added_nodes,
        changed_nodes=changed_nodes,
        removed_nodes=removed_nodes,
        added_tables=added_tables,
        changed_tables=changed_tables,
        removed_tables=removed_tables,
        added_endpoints=added_endpoints,
        changed_endpoints=changed_endpoints,
        removed_endpoints=removed_endpoints,
        scale_changes=scale_changes,
    )
