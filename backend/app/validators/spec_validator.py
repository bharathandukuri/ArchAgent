import re
from typing import Any

from app.schemas.spec import APISpec, ArchitectureSpec, ERDSpec, HLDSpec, LLDSpec


class SpecValidationError(ValueError):
    """Raised when generated architecture output fails semantic or structural rules."""


class TruncatedResponseError(SpecValidationError):
    """Raised when an LLM response was truncated before clean completion."""


MAX_HLD_NODES = 25
MAX_ERD_TABLES = 15
MAX_SEQUENCE_FLOWS = 3


def check_ollama_response(payload: dict[str, Any]) -> str:
    """Validate Ollama completion metadata and return raw assistant content."""
    done = payload.get("done", False)
    done_reason = payload.get("done_reason")
    if done_reason == "length" or not done:
        raise TruncatedResponseError(
            f"Ollama output truncated or incomplete (done={done}, done_reason={done_reason})"
        )

    message = payload.get("message") or {}
    content = (message.get("content") or "").strip()
    if not content:
        raise SpecValidationError("Ollama returned empty message content")
    return content


def validate_hld(hld: HLDSpec) -> set[str]:
    if not hld.nodes:
        raise SpecValidationError("HLD nodes list cannot be empty")
    if len(hld.nodes) > MAX_HLD_NODES:
        raise SpecValidationError(f"HLD cannot exceed {MAX_HLD_NODES} nodes (got {len(hld.nodes)})")
    if not hld.edges:
        raise SpecValidationError("HLD edges list cannot be empty")

    node_ids: set[str] = set()
    for node in hld.nodes:
        if node.id in node_ids:
            raise SpecValidationError(f"Found duplicate HLD node id: {node.id}")
        needs_justification = (
            node.kind in ("cache", "queue")
            or "replica" in node.id.lower()
            or "replica" in node.label.lower()
        )
        if needs_justification:
            just = node.justification.strip()
            if not just or not re.search(r"\d", just):
                raise SpecValidationError(
                    f"Component '{node.id}' ({node.kind}) must state which number justifies it in justification"
                )
        node_ids.add(node.id)

    connected: set[str] = set()
    for edge in hld.edges:
        if edge.source not in node_ids:
            raise SpecValidationError(f"HLD edge references missing source node: {edge.source}")
        if edge.target not in node_ids:
            raise SpecValidationError(f"HLD edge references missing target node: {edge.target}")
        connected.add(edge.source)
        connected.add(edge.target)

    orphans = sorted(node_ids - connected)
    if orphans:
        raise SpecValidationError(f"Found orphan HLD nodes with no edges: {', '.join(orphans)}")
    return node_ids


def validate_erd(erd: ERDSpec) -> set[str]:
    if not erd.tables:
        raise SpecValidationError("ERD tables list cannot be empty")
    if len(erd.tables) > MAX_ERD_TABLES:
        raise SpecValidationError(
            f"ERD cannot exceed {MAX_ERD_TABLES} tables (got {len(erd.tables)})"
        )

    table_cols: dict[str, set[str]] = {}
    for table in erd.tables:
        if table.name in table_cols:
            raise SpecValidationError(f"Found duplicate ERD table name: {table.name}")
        if not table.columns:
            raise SpecValidationError(f"ERD table '{table.name}' has no columns")
        if not any(col.primary_key for col in table.columns):
            raise SpecValidationError(f"ERD table '{table.name}' must define a primary key")
        table_cols[table.name] = {col.name for col in table.columns}

    for table in erd.tables:
        for fk in table.foreign_keys:
            if fk.column not in table_cols[table.name]:
                raise SpecValidationError(
                    f"Foreign key column '{fk.column}' missing on table '{table.name}'"
                )
            if fk.references_table not in table_cols:
                raise SpecValidationError(
                    f"Foreign key on '{table.name}.{fk.column}' references missing table '{fk.references_table}'"
                )
            if fk.references_column not in table_cols[fk.references_table]:
                raise SpecValidationError(
                    f"Foreign key on '{table.name}.{fk.column}' references missing column "
                    f"'{fk.references_table}.{fk.references_column}'"
                )
    return set(table_cols.keys())


def validate_lld(lld: LLDSpec, valid_node_ids: set[str]) -> None:
    if not lld.sequence_flows:
        raise SpecValidationError("LLD sequence_flows list cannot be empty")
    if len(lld.sequence_flows) > MAX_SEQUENCE_FLOWS:
        raise SpecValidationError(
            f"LLD cannot exceed {MAX_SEQUENCE_FLOWS} sequence flows (got {len(lld.sequence_flows)})"
        )
    for flow in lld.sequence_flows:
        if not flow.steps:
            raise SpecValidationError(f"Sequence flow '{flow.name}' has no steps")
        for step in flow.steps:
            if step.from_id not in valid_node_ids:
                raise SpecValidationError(
                    f"Sequence step in '{flow.name}' references missing node '{step.from_id}'"
                )
            if step.to_id not in valid_node_ids:
                raise SpecValidationError(
                    f"Sequence step in '{flow.name}' references missing node '{step.to_id}'"
                )


def validate_api(
    api: APISpec,
    valid_node_ids: set[str],
    valid_table_names: set[str],
    valid_operation_ids: set[str] | None = None,
) -> None:
    if not api.endpoints:
        raise SpecValidationError("API endpoints list cannot be empty")
    covered_ops: set[str] = set()
    for ep in api.endpoints:
        if ep.service_id not in valid_node_ids:
            raise SpecValidationError(
                f"API endpoint '{ep.method} {ep.path}' references missing service '{ep.service_id}'"
            )
        for tbl in ep.tables_touched:
            if tbl not in valid_table_names:
                raise SpecValidationError(
                    f"API endpoint '{ep.method} {ep.path}' references missing table '{tbl}'"
                )
        if valid_operation_ids is not None:
            for op_id in ep.operation_ids:
                if op_id not in valid_operation_ids:
                    raise SpecValidationError(
                        f"API endpoint '{ep.method} {ep.path}' references unknown operation '{op_id}'"
                    )
                covered_ops.add(op_id)

    if valid_operation_ids:
        uncovered = sorted(valid_operation_ids - covered_ops)
        if uncovered:
            raise SpecValidationError(
                f"Every operation must map to at least one API endpoint; unmapped operations: {', '.join(uncovered)}"
            )


def validate_architecture_spec(spec: ArchitectureSpec) -> None:
    """Validate structural caps, non-empty sections, and cross-artifact referential integrity."""
    node_ids = validate_hld(spec.hld)
    table_names = validate_erd(spec.erd)
    validate_lld(spec.lld, node_ids)
    valid_ops = {op.id for op in spec.operations} if spec.operations else None
    validate_api(spec.api, node_ids, table_names, valid_operation_ids=valid_ops)
