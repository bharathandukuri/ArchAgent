import json
from typing import Any

from pydantic import BaseModel

from app.agents.base import BaseAgent
from app.schemas.dynamic import build_api_json_schema
from app.schemas.spec import APISpec, ERDSpec, OperationSpec
from app.validators.spec_validator import validate_api


class APIDesignerInput(BaseModel):
    title: str
    user_prompt: str
    node_ids: list[str]
    erd: ERDSpec
    operations: list[OperationSpec]
    feedback: str | None = None


class APIDesignerAgent(BaseAgent[APIDesignerInput, APISpec]):
    name = "api_designer"
    stage = "api"
    label = "API Designer"
    max_retries = 2
    role_prompt = (
        "You are the API Designer agent. Design clean REST endpoints under base_path (default '/api/v1') "
        "covering EVERY operation ID. Keep endpoint.path relative (e.g. '/submissions', NOT '/api/v1/submissions'). "
        "service_id MUST come from the provided HLD node IDs, tables_touched MUST come from the ERD table names, "
        "each endpoint's operation_ids array MUST be non-empty using the exact provided operation IDs, "
        "every operation ID MUST appear in at least one endpoint's operation_ids, "
        "and every write operation MUST map to an endpoint touching the table(s) that hold its data."
    )

    def start_message(self, payload: APIDesignerInput) -> str:
        return "Designing API endpoints mapped to operations and backing tables..."

    def build_user_prompt(self, payload: APIDesignerInput) -> str:
        tables_summary = json.dumps(
            [
                {"table": t.name, "columns": [c.name for c in t.columns]}
                for t in payload.erd.tables
            ],
            indent=2,
        )
        op_ids = [op.id for op in payload.operations]
        ops_json = json.dumps([op.model_dump() for op in payload.operations], indent=2)
        base = (
            f"System: {payload.title}\n"
            f"Requirements: {payload.user_prompt}\n"
            f"Services: {payload.node_ids}\n"
            f"Required Operation IDs (ALL must be mapped via endpoint.operation_ids): {op_ids}\n"
            f"Tables:\n{tables_summary}\n"
            f"Operations:\n{ops_json}"
        )
        if payload.feedback:
            base += f"\n\nREVIEW FEEDBACK TO FIX:\n{payload.feedback}"
        return base

    def build_json_schema(self, payload: APIDesignerInput) -> dict[str, Any]:
        table_names = [t.name for t in payload.erd.tables]
        op_ids = [op.id for op in payload.operations]
        return build_api_json_schema(payload.node_ids, table_names, operation_ids=op_ids)

    def validate_output(
        self, raw_data: dict[str, Any], payload: APIDesignerInput
    ) -> APISpec:
        api = APISpec.model_validate(raw_data)
        valid_node_ids = set(payload.node_ids)
        valid_table_names = {t.name for t in payload.erd.tables}
        valid_op_ids = {op.id for op in payload.operations}
        validate_api(
            api,
            valid_node_ids,
            valid_table_names,
            valid_operation_ids=valid_op_ids,
            operations=payload.operations,
            erd=payload.erd,
        )
        return api
