from typing import Literal

from pydantic import BaseModel, Field


class ScaleMetrics(BaseModel):
    dau: int = Field(default=100_000, ge=1)
    avg_rps: float = Field(default=200.0, gt=0)
    peak_rps: float = Field(default=800.0, gt=0)
    read_write_ratio: str = Field(default="20:1")
    avg_payload_kb: float = Field(default=2.0, gt=0)
    retention_years: int = Field(default=5, ge=1, le=50)
    p99_latency_ms: int = Field(default=150, ge=1)
    availability_sla: str = Field(default="99.9%")
    assumed_fields: list[str] = Field(default_factory=list)


class IntentClassification(BaseModel):
    intent: Literal["generate", "modify", "qa", "clarify", "off_topic"]
    title: str
    summary: str
    missing_numbers: list[str] = Field(default_factory=list)
    scale_metrics: ScaleMetrics
    clarifying_questions: list[str] = Field(default_factory=list)


class HLDNode(BaseModel):
    id: str
    label: str
    kind: Literal["client", "gateway", "service", "database", "cache", "queue", "external"]
    technology: str
    layer: Literal["edge", "compute", "data", "async", "external"]
    responsibilities: list[str] = Field(default_factory=list)


class HLDEdge(BaseModel):
    source: str
    target: str
    protocol: str
    label: str
    async_flow: bool = False


class HLDSpec(BaseModel):
    nodes: list[HLDNode]
    edges: list[HLDEdge]


class ColumnSpec(BaseModel):
    name: str
    data_type: str
    nullable: bool = False
    primary_key: bool = False
    unique: bool = False
    indexed: bool = False


class ForeignKeySpec(BaseModel):
    column: str
    references_table: str
    references_column: str


class TableSpec(BaseModel):
    name: str
    columns: list[ColumnSpec]
    foreign_keys: list[ForeignKeySpec] = Field(default_factory=list)


class ERDSpec(BaseModel):
    tables: list[TableSpec]


class SequenceStep(BaseModel):
    from_id: str
    to_id: str
    message: str
    is_async: bool = False
    is_return: bool = False


class SequenceFlow(BaseModel):
    name: str
    description: str
    steps: list[SequenceStep]


class LLDSpec(BaseModel):
    sequence_flows: list[SequenceFlow]


class EndpointSpec(BaseModel):
    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE"]
    path: str
    summary: str
    service_id: str
    auth_required: bool = True
    rate_limit_rpm: int | None = None
    tables_touched: list[str] = Field(default_factory=list)
    request_schema: dict[str, str] = Field(default_factory=dict)
    response_schema: dict[str, str] = Field(default_factory=dict)


class APISpec(BaseModel):
    base_path: str = "/api/v1"
    endpoints: list[EndpointSpec]


class NarrativeSpec(BaseModel):
    tradeoffs: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)


class ArchitectureSpec(BaseModel):
    title: str
    summary: str
    scale_metrics: ScaleMetrics
    hld: HLDSpec
    erd: ERDSpec
    lld: LLDSpec
    api: APISpec
    tradeoffs: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)


class SequenceDiagramArtifact(BaseModel):
    name: str
    description: str
    code: str


class CompiledArtifacts(BaseModel):
    hld_mermaid: str
    erd_mermaid: str
    sequence_diagrams: list[SequenceDiagramArtifact]
    sql_ddl: str
    openapi_yaml: str
    markdown_doc: str
