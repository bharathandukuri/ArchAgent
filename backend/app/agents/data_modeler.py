import json
from typing import Any

from pydantic import BaseModel, Field

from app.agents.base import BaseAgent
from app.schemas.dynamic import build_erd_json_schema
from app.schemas.spec import ERDSpec, OperationSpec, ScaleMetrics, WorkloadNeed
from app.validators.spec_validator import validate_erd


class DataModelerInput(BaseModel):
    title: str
    summary: str
    node_ids: list[str]
    operations: list[OperationSpec]
    scale_metrics: ScaleMetrics
    workload_needs: list[WorkloadNeed] = Field(default_factory=list)
    feedback: str | None = None


class DataModelerAgent(BaseAgent[DataModelerInput, ERDSpec]):
    name = "data_modeler"
    stage = "erd"
    label = "Data Modeler"
    max_retries = 2
    role_prompt = (
        "You are the Data Modeler agent. Design a clean, normalized PostgreSQL schema (ERD) with 4 to 10 tables "
        "(3 to 8 essential columns each, scaled appropriately to the app's domain) supporting EVERY read and write operation "
        "(including MCQ questions/answers, test cases, submissions, etc. if required). "
        "Every table MUST have at least one primary_key=true column. "
        "Every child table referencing another table MUST include non-empty foreign_keys objects pointing to existing tables and columns, e.g. "
        'foreign_keys: [{"column": "assessment_id", "references_table": "assessments", "references_column": "id", "one_to_one": false}]. '
        "NEVER mark status, type, role, kind, or non-one-to-one foreign key columns as unique=true."
    )

    def start_message(self, payload: DataModelerInput) -> str:
        return "Modeling PostgreSQL tables, keys, relationships, and indexes..."

    def build_user_prompt(self, payload: DataModelerInput) -> str:
        ops_json = json.dumps([op.model_dump() for op in payload.operations], indent=2)
        base = (
            f"System: {payload.title}\n"
            f"Summary: {payload.summary}\n"
            f"Workload Needs: {payload.workload_needs}\n"
            f"HLD Nodes: {', '.join(payload.node_ids)}\n"
            f"Scale Metrics: {json.dumps(payload.scale_metrics.model_dump())}\n"
            f"Operations:\n{ops_json}"
        )
        if payload.feedback:
            base += f"\n\nREVIEW FEEDBACK TO FIX:\n{payload.feedback}"
        return base

    def build_json_schema(self, payload: DataModelerInput) -> dict[str, Any]:
        return build_erd_json_schema()

    def validate_output(
        self, raw_data: dict[str, Any], payload: DataModelerInput
    ) -> ERDSpec:
        erd = ERDSpec.model_validate(raw_data)
        validate_erd(erd, operations=payload.operations)
        return erd
