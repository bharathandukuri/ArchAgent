import pytest

from app.schemas.dynamic import build_api_json_schema, build_lld_json_schema
from app.schemas.spec import APISpec, LLDSpec


def _find_enum_values(schema: dict, target_prop: str) -> list[str] | None:
    """Recursively locate an enum constraint for a property in a JSON schema."""
    if isinstance(schema, dict):
        props = schema.get("properties")
        if isinstance(props, dict) and target_prop in props:
            prop_def = props[target_prop]
            if "enum" in prop_def:
                return prop_def["enum"]
            if "items" in prop_def and isinstance(prop_def["items"], dict) and "enum" in prop_def["items"]:
                return prop_def["items"]["enum"]
        for value in schema.values():
            found = _find_enum_values(value, target_prop)
            if found is not None:
                return found
    elif isinstance(schema, list):
        for item in schema:
            found = _find_enum_values(item, target_prop)
            if found is not None:
                return found
    return None


def test_build_lld_json_schema_injects_node_id_enums():
    node_ids = ["client", "gateway", "auth_svc", "postgres_db"]
    schema = build_lld_json_schema(node_ids)

    assert _find_enum_values(schema, "from_id") == node_ids
    assert _find_enum_values(schema, "to_id") == node_ids

    # Schema still validates valid LLDSpec payloads
    payload = {
        "sequence_flows": [
            {
                "name": "Login",
                "description": "User login",
                "steps": [
                    {"from_id": "client", "to_id": "gateway", "message": "POST /login"},
                    {"from_id": "gateway", "to_id": "auth_svc", "message": "Verify creds"},
                ],
            }
        ]
    }
    parsed = LLDSpec.model_validate(payload)
    assert len(parsed.sequence_flows) == 1


def test_build_lld_json_schema_deduplicates_and_rejects_empty():
    schema = build_lld_json_schema(["a", "b", "a"])
    assert _find_enum_values(schema, "from_id") == ["a", "b"]

    with pytest.raises(ValueError, match="node_ids"):
        build_lld_json_schema([])


def test_build_api_json_schema_injects_node_and_table_enums():
    node_ids = ["gateway", "orders_svc"]
    table_names = ["orders", "order_items"]
    op_ids = ["create_order", "get_order"]
    schema = build_api_json_schema(node_ids, table_names, operation_ids=op_ids)

    assert _find_enum_values(schema, "service_id") == node_ids
    assert _find_enum_values(schema, "tables_touched") == table_names
    assert _find_enum_values(schema, "operation_ids") == op_ids

    payload = {
        "base_path": "/api/v1",
        "endpoints": [
            {
                "method": "POST",
                "path": "/orders",
                "summary": "Create order",
                "service_id": "orders_svc",
                "auth_required": True,
                "rate_limit_rpm": 60,
                "tables_touched": ["orders", "order_items"],
                "request_schema": {"sku": "string"},
                "response_schema": {"order_id": "uuid"},
            }
        ],
    }
    parsed = APISpec.model_validate(payload)
    assert parsed.endpoints[0].service_id == "orders_svc"


def test_build_api_json_schema_rejects_empty_inputs():
    with pytest.raises(ValueError, match="node_ids"):
        build_api_json_schema([], ["users"])
    with pytest.raises(ValueError, match="table_names"):
        build_api_json_schema(["svc"], [])
