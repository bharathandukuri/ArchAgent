import copy
from typing import Any

from app.schemas.spec import APISpec, ERDSpec, LLDSpec


def _dedupe_preserve_order(items: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for item in items:
        if item and item not in seen:
            seen.add(item)
            result.append(item)
    return result


def _inject_enum(node: Any, target_prop: str, values: list[str], is_array: bool = False) -> None:
    if isinstance(node, dict):
        props = node.get("properties")
        if isinstance(props, dict) and target_prop in props and isinstance(props[target_prop], dict):
            prop_schema = props[target_prop]
            if is_array:
                items = prop_schema.setdefault("items", {"type": "string"})
                if isinstance(items, dict):
                    items["enum"] = list(values)
            else:
                prop_schema["enum"] = list(values)
        for val in node.values():
            _inject_enum(val, target_prop, values, is_array=is_array)
    elif isinstance(node, list):
        for item in node:
            _inject_enum(item, target_prop, values, is_array=is_array)


def _ensure_required_props(node: Any, required_props: list[str]) -> None:
    if isinstance(node, dict):
        props = node.get("properties")
        if isinstance(props, dict) and any(p in props for p in required_props):
            req = list(node.get("required") or [])
            for p in required_props:
                if p in props and p not in req:
                    req.append(p)
            node["required"] = req
        for val in node.values():
            _ensure_required_props(val, required_props)
    elif isinstance(node, list):
        for item in node:
            _ensure_required_props(item, required_props)


def build_erd_json_schema() -> dict[str, Any]:
    """Build ERDSpec JSON schema requiring foreign_keys on every table definition."""
    schema = copy.deepcopy(ERDSpec.model_json_schema())
    _ensure_required_props(schema, ["foreign_keys"])
    return schema


def build_lld_json_schema(node_ids: list[str]) -> dict[str, Any]:
    """Build LLDSpec JSON schema constraining sequence step participants to HLD node_ids."""
    unique_ids = _dedupe_preserve_order(node_ids)
    if not unique_ids:
        raise ValueError("node_ids must be a non-empty list")

    schema = copy.deepcopy(LLDSpec.model_json_schema())
    _inject_enum(schema, "from_id", unique_ids)
    _inject_enum(schema, "to_id", unique_ids)
    return schema


def build_api_json_schema(
    node_ids: list[str],
    table_names: list[str],
    operation_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Build APISpec JSON schema constraining service_id, tables_touched, and operation_ids."""
    unique_nodes = _dedupe_preserve_order(node_ids)
    if not unique_nodes:
        raise ValueError("node_ids must be a non-empty list")

    unique_tables = _dedupe_preserve_order(table_names)
    if not unique_tables:
        raise ValueError("table_names must be a non-empty list")

    schema = copy.deepcopy(APISpec.model_json_schema())
    _inject_enum(schema, "service_id", unique_nodes)
    _inject_enum(schema, "tables_touched", unique_tables, is_array=True)
    _ensure_required_props(schema, ["tables_touched"])
    if operation_ids:
        unique_ops = _dedupe_preserve_order(operation_ids)
        if unique_ops:
            _inject_enum(schema, "operation_ids", unique_ops, is_array=True)
            _ensure_required_props(schema, ["operation_ids"])
            # Require at least 1 operation_id per endpoint during constrained decoding
            defs = schema.get("$defs") or {}
            ep_schema = defs.get("EndpointSpec")
            if isinstance(ep_schema, dict):
                op_prop = (ep_schema.get("properties") or {}).get("operation_ids")
                if isinstance(op_prop, dict):
                    op_prop["minItems"] = 1
    return schema
