import re
from typing import Any

from app.compilers.openapi_compiler import normalize_api_path
from app.schemas.spec import (
    APISpec,
    ArchitectureSpec,
    ERDSpec,
    HLDSpec,
    LLDSpec,
    OperationsSpec,
    OperationSpec,
    TableSpec,
)


class SpecValidationError(ValueError):
    """Raised when generated architecture output fails semantic or structural rules."""


class TruncatedResponseError(SpecValidationError):
    """Raised when an LLM response was truncated before clean completion."""


MAX_HLD_NODES = 25
MAX_ERD_TABLES = 15
MAX_SEQUENCE_FLOWS = 3

_LOW_CARDINALITY_COL_RE = re.compile(
    r"(^|_)(status|type|role|kind|state|mode|category|phase|stage|level|grade)$",
    re.IGNORECASE,
)

_PLACEHOLDER_VALUES = {"...", "..", ".", "n/a", "na", "tbd", "todo", "none", "placeholder", "-"}

_CODE_OP_RE = re.compile(
    r"(?:^|[^a-z])(?:source_?code|submit_?code|code_?submission|code_?solution|code_?round)(?:$|[^a-z])",
    re.IGNORECASE,
)
_SMALL_PAYLOAD_OP_RE = re.compile(
    r"(?:^|[^a-z])(?:login|sign_?in|authenticate|auth_?token|mcq)(?:$|[^a-z])",
    re.IGNORECASE,
)
_ADMIN_ACTOR_RE = re.compile(
    r"(?:^|[^a-z])(?:admin|administrator|superadmin|moderator|system_?admin)(?:$|[^a-z])",
    re.IGNORECASE,
)
_MCQ_TOKEN_RE = re.compile(r"(?:^|[^a-z])mcq(?:$|[^a-z])", re.IGNORECASE)
_TEST_CASE_TOKEN_RE = re.compile(r"(?:^|[^a-z])test_?cases?(?:$|[^a-z])", re.IGNORECASE)

_PAYLOAD_MAX_KB: dict[str, float] = {
    "auth": 32.0,
    "mcq": 32.0,
    "analytics": 32.0,
    "code": 128.0,
    "metadata": 256.0,
    "text": 256.0,
    "document": 10_240.0,
    "media": 102_400.0,
    "other": 1_024.0,
}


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


def validate_operations(
    operations: list[OperationSpec] | OperationsSpec,
    actor_shares: dict[str, float] | None = None,
) -> None:
    """Validate operation payload sanity by data_type and actor_shares bounds."""
    if isinstance(operations, OperationsSpec):
        ops_list = operations.operations
        shares = operations.actor_shares
        actors = operations.actors
    else:
        ops_list = operations
        shares = actor_shares or {}
        actors = []

    seen_ids: set[str] = set()
    for op in ops_list:
        if op.id in seen_ids:
            raise SpecValidationError(f"Duplicate operation id: {op.id}")
        seen_ids.add(op.id)

        dtype = op.data_type
        lower_text = f"{op.id} {op.name} {op.description}".lower()
        if dtype == "metadata":
            if _CODE_OP_RE.search(lower_text):
                dtype = "code"
            elif _SMALL_PAYLOAD_OP_RE.search(lower_text):
                dtype = "mcq"

        max_kb = _PAYLOAD_MAX_KB.get(dtype, 256.0)
        if op.payload_kb > max_kb:
            raise SpecValidationError(
                f"Operation '{op.id}' ({dtype}) payload {op.payload_kb} KB exceeds realistic limit ({max_kb} KB)"
            )

    if shares:
        for actor, share in shares.items():
            if share <= 0 or share > 1.0:
                raise SpecValidationError(
                    f"Actor share for '{actor}' must be in (0, 1.0] (got {share})"
                )
        for actor in actors:
            if actor not in shares:
                raise SpecValidationError(f"Missing actor_shares entry for actor '{actor}'")
        if len(shares) > 1:
            admin_names = [a for a in shares if _ADMIN_ACTOR_RE.search(a)]
            primary_names = [a for a in shares if a not in admin_names]
            if primary_names:
                for admin_actor in admin_names:
                    if shares[admin_actor] > 0.5:
                        raise SpecValidationError(
                            f"Admin actor '{admin_actor}' share ({shares[admin_actor]}) is unrealistically high when end-users exist"
                        )


def validate_hld(hld: HLDSpec, workload_needs: list[str] | None = None) -> set[str]:
    if not hld.nodes:
        raise SpecValidationError("HLD nodes list cannot be empty")
    if len(hld.nodes) > MAX_HLD_NODES:
        raise SpecValidationError(f"HLD cannot exceed {MAX_HLD_NODES} nodes (got {len(hld.nodes)})")
    if not hld.edges:
        raise SpecValidationError("HLD edges list cannot be empty")

    needs = set(workload_needs or [])
    need_keywords = ("untrusted", "sandbox", "long_job", "long job", "file", "realtime", "websocket", "concurrent")

    node_ids: set[str] = set()
    kinds_present: set[str] = set()
    for node in hld.nodes:
        if node.id in node_ids:
            raise SpecValidationError(f"Found duplicate HLD node id: {node.id}")
        needs_justification = (
            node.kind in ("cache", "queue", "worker", "sandbox", "object_store")
            or "replica" in node.id.lower()
            or "replica" in node.label.lower()
        )
        if needs_justification:
            just = node.justification.strip()
            has_num = bool(re.search(r"\d", just))
            has_workload = bool(needs) and any(k in just.lower() for k in need_keywords)
            if not just or (not has_num and not has_workload):
                reason = "number or workload need" if needs else "number"
                raise SpecValidationError(
                    f"Component '{node.id}' ({node.kind}) must state which {reason} justifies it in justification"
                )
        node_ids.add(node.id)
        kinds_present.add(node.kind)

    if "untrusted_code" in needs:
        has_queue = "queue" in kinds_present or any("queue" in n.id.lower() for n in hld.nodes)
        has_worker = "worker" in kinds_present or any(
            "worker" in n.id.lower() or "worker" in n.label.lower() or "runner" in n.id.lower()
            for n in hld.nodes
        )
        has_sandbox = "sandbox" in kinds_present or any(
            "sandbox" in n.id.lower() or "sandbox" in n.label.lower() or "sandbox" in n.technology.lower()
            for n in hld.nodes
        )
        if not (has_queue and has_worker and has_sandbox):
            raise SpecValidationError(
                "Workload need 'untrusted_code' requires a queue, worker, and isolated sandbox in HLD"
            )
    if "long_jobs" in needs:
        has_queue = "queue" in kinds_present or any("queue" in n.id.lower() for n in hld.nodes)
        has_worker = "worker" in kinds_present or any(
            "worker" in n.id.lower() or "worker" in n.label.lower()
            for n in hld.nodes
        )
        if not (has_queue and has_worker):
            raise SpecValidationError("Workload need 'long_jobs' requires a queue and worker in HLD")
    if "file_storage" in needs:
        has_obj = "object_store" in kinds_present or any(
            any(tok in (n.technology + " " + n.id).lower() for tok in ("s3", "minio", "blob", "object"))
            for n in hld.nodes
        )
        if not has_obj:
            raise SpecValidationError("Workload need 'file_storage' requires object storage (object_store) in HLD")
    if "realtime" in needs:
        has_rt = any(
            n.kind in ("cache", "queue")
            or any(tok in (n.technology + " " + n.id + " " + n.label).lower() for tok in ("websocket", "ws", "realtime", "pubsub", "sse"))
            for n in hld.nodes
        )
        if not has_rt:
            raise SpecValidationError("Workload need 'realtime' requires a realtime gateway/pubsub/cache component in HLD")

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


def _table_tokens(table: TableSpec) -> str:
    return (table.name + " " + " ".join(c.name for c in table.columns)).lower()


def _write_op_backing_error(
    op: OperationSpec,
    tables: list[TableSpec],
    *,
    available_tables: list[TableSpec] | None = None,
) -> str | None:
    """Return an error string if a write operation lacks backing MCQ/question or test case tables/columns."""
    combined_tokens = " ".join(_table_tokens(t) for t in tables)
    op_text = f"{op.id} {op.name} {op.data_type}".lower()

    if op.data_type == "mcq" or _MCQ_TOKEN_RE.search(op_text):
        mcq_keys = ("mcq", "question", "option", "choice", "answer", "quiz")
        if not any(k in combined_tokens for k in mcq_keys):
            hint = ""
            if available_tables:
                matching = [t.name for t in available_tables if any(k in _table_tokens(t) for k in mcq_keys)]
                if matching:
                    hint = f" (include one of: {', '.join(matching)})"
            return f"Write operation '{op.id}' has no backing MCQ/question/answer table or columns{hint}"

    if _TEST_CASE_TOKEN_RE.search(op_text):
        tc_keys = ("test_case", "testcase", "test", "expected", "input")
        if not any(k in combined_tokens for k in tc_keys):
            hint = ""
            if available_tables:
                matching = [t.name for t in available_tables if any(k in _table_tokens(t) for k in tc_keys)]
                if matching:
                    hint = f" (include one of: {', '.join(matching)})"
            return f"Write operation '{op.id}' has no backing test case table or columns{hint}"
    return None


def validate_erd(erd: ERDSpec, operations: list[OperationSpec] | None = None) -> set[str]:
    if not erd.tables:
        raise SpecValidationError("ERD tables list cannot be empty")
    if len(erd.tables) > MAX_ERD_TABLES:
        raise SpecValidationError(
            f"ERD cannot exceed {MAX_ERD_TABLES} tables (got {len(erd.tables)})"
        )

    table_cols: dict[str, set[str]] = {}
    total_fks = 0
    for table in erd.tables:
        if table.name in table_cols:
            raise SpecValidationError(f"Found duplicate ERD table name: {table.name}")
        if not table.columns:
            raise SpecValidationError(f"ERD table '{table.name}' has no columns")
        if not any(col.primary_key for col in table.columns):
            raise SpecValidationError(f"ERD table '{table.name}' must define a primary key")
        table_cols[table.name] = {col.name for col in table.columns}
        total_fks += len(table.foreign_keys)

    if len(erd.tables) > 1 and total_fks == 0:
        raise SpecValidationError(
            "Multi-table ERD must define foreign key relationships between related tables"
        )

    for table in erd.tables:
        fk_by_col = {fk.column: fk for fk in table.foreign_keys}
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

        for col in table.columns:
            if col.unique and not col.primary_key:
                if _LOW_CARDINALITY_COL_RE.search(col.name):
                    raise SpecValidationError(
                        f"Column '{table.name}.{col.name}' represents a status/type/role and must not be UNIQUE"
                    )
                if col.name in fk_by_col and not fk_by_col[col.name].one_to_one:
                    raise SpecValidationError(
                        f"Foreign key '{table.name}.{col.name}' cannot be UNIQUE unless declared one_to_one=true"
                    )
                if col.name.lower().endswith("_id") and col.name not in fk_by_col:
                    raise SpecValidationError(
                        f"ID column '{table.name}.{col.name}' without a declared one-to-one foreign key cannot be UNIQUE"
                    )

    if operations:
        erd_errors: list[str] = []
        for op in operations:
            if op.kind == "write":
                err = _write_op_backing_error(op, erd.tables)
                if err:
                    erd_errors.append(err)
        if erd_errors:
            raise SpecValidationError("; ".join(erd_errors))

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


def validate_narrative(tradeoffs: list[str], risks: list[str]) -> None:
    """Reject placeholder or trivially short trade-offs and risks."""
    for label, entries in (("tradeoffs", tradeoffs), ("risks", risks)):
        if not entries:
            raise SpecValidationError(f"Architecture {label} list cannot be empty")
        for item in entries:
            cleaned = item.strip()
            if cleaned.lower() in _PLACEHOLDER_VALUES or len(cleaned) < 20 or len(cleaned.split()) < 4:
                raise SpecValidationError(
                    f"Architecture {label} entry is placeholder or too short: {cleaned!r}"
                )


def validate_api(
    api: APISpec,
    valid_node_ids: set[str],
    valid_table_names: set[str],
    valid_operation_ids: set[str] | None = None,
    operations: list[OperationSpec] | None = None,
    erd: ERDSpec | None = None,
) -> None:
    if not api.endpoints:
        raise SpecValidationError("API endpoints list cannot be empty")

    # Normalize paths cleanly so base_path appears once
    base = api.base_path.strip().rstrip("/")
    covered_ops: set[str] = set()
    ops_endpoints: dict[str, list[list[str]]] = {}

    for ep in api.endpoints:
        norm_rel, full_path = normalize_api_path(base, ep.path)
        ep.path = norm_rel
        if base and full_path.count(base) > 1:
            raise SpecValidationError(
                f"Endpoint path '{full_path}' repeats base_path '{base}'"
            )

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
                ops_endpoints.setdefault(op_id, []).append(ep.tables_touched)

    if valid_operation_ids:
        uncovered = sorted(valid_operation_ids - covered_ops)
        if uncovered:
            raise SpecValidationError(
                f"Every operation must map to at least one API endpoint; unmapped operations: {', '.join(uncovered)}"
            )

    if operations:
        tables_by_name = {t.name: t for t in erd.tables} if erd is not None else {}
        api_write_errors: list[str] = []
        for op in operations:
            if op.kind != "write":
                continue
            touched_lists = ops_endpoints.get(op.id, [])
            if not any(lst for lst in touched_lists):
                api_write_errors.append(
                    f"Write operation '{op.id}' must map to an endpoint that touches at least one table"
                )
                continue
            if tables_by_name:
                touched_tables = [tables_by_name[t] for lst in touched_lists for t in lst if t in tables_by_name]
                err = _write_op_backing_error(
                    op,
                    touched_tables,
                    available_tables=list(erd.tables) if erd is not None else None,
                )
                if err:
                    api_write_errors.append(err)
        if api_write_errors:
            raise SpecValidationError("; ".join(api_write_errors))


def validate_architecture_spec(spec: ArchitectureSpec) -> None:
    """Validate structural caps, non-empty sections, and cross-artifact referential integrity."""
    if spec.operations:
        validate_operations(spec.operations, actor_shares=spec.actor_shares or None)
    node_ids = validate_hld(spec.hld, workload_needs=list(spec.workload_needs))
    table_names = validate_erd(spec.erd, operations=spec.operations or None)
    validate_lld(spec.lld, node_ids)
    valid_ops = {op.id for op in spec.operations} if spec.operations else None
    validate_api(
        spec.api,
        node_ids,
        table_names,
        valid_operation_ids=valid_ops,
        operations=spec.operations or None,
        erd=spec.erd,
    )
    if spec.tradeoffs or spec.risks:
        validate_narrative(spec.tradeoffs, spec.risks)
