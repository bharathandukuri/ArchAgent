from typing import Literal

from pydantic import BaseModel, Field

ProvenanceKind = Literal["given", "assumed", "calculated"]
WorkloadNeed = Literal["untrusted_code", "long_jobs", "file_storage", "realtime"]
OperationDataType = Literal[
    "auth",
    "metadata",
    "code",
    "mcq",
    "text",
    "document",
    "media",
    "analytics",
    "other",
]


class UserGivenScale(BaseModel):
    """Only numbers explicitly stated by the user; unset fields stay None."""

    dau: int | None = Field(default=None, ge=1)
    concurrent_users: int | None = Field(default=None, ge=1)
    avg_rps: float | None = Field(default=None, gt=0)
    peak_rps: float | None = Field(default=None, gt=0)
    read_write_ratio: str | None = None
    avg_payload_kb: float | None = Field(default=None, gt=0)
    retention_years: int | None = Field(default=None, ge=1, le=50)
    p99_latency_ms: int | None = Field(default=None, ge=1)
    availability_sla: str | None = None


class OperationSpec(BaseModel):
    id: str
    name: str
    actor: str
    kind: Literal["read", "write"]
    calls_per_user_per_day: float = Field(gt=0)
    payload_kb: float = Field(gt=0)
    data_type: OperationDataType = "metadata"
    description: str = ""


class OperationsSpec(BaseModel):
    actors: list[str] = Field(min_length=1)
    actor_shares: dict[str, float] = Field(default_factory=dict)
    proposed_dau: int = Field(ge=1)
    proposed_dau_reason: str
    proposed_retention_years: int = Field(default=3, ge=1, le=50)
    proposed_p99_latency_ms: int = Field(default=200, gt=0)
    proposed_availability_sla: str = Field(default="99.9%")
    operations: list[OperationSpec] = Field(min_length=5, max_length=12)


class ScaleMetrics(BaseModel):
    dau: int = Field(ge=1)
    concurrent_users: int | None = Field(default=None, ge=1)
    dau_reason: str = ""
    avg_rps: float = Field(gt=0)
    peak_rps: float = Field(gt=0)
    peak_multiplier: float = Field(default=4.0, gt=0)
    read_write_ratio: str
    avg_payload_kb: float = Field(gt=0)
    daily_storage_gb: float = Field(default=0.0, ge=0)
    retention_years: int = Field(ge=1, le=50)
    p99_latency_ms: int = Field(ge=1)
    availability_sla: str
    provenance: dict[str, ProvenanceKind] = Field(default_factory=dict)
    assumed_fields: list[str] = Field(default_factory=list)


class IntentClassification(BaseModel):
    intent: Literal["generate", "off_topic"]
    title: str
    summary: str
    user_scale: UserGivenScale = Field(default_factory=UserGivenScale)
    workload_needs: list[WorkloadNeed] = Field(default_factory=list)
    constraints: list[str] = Field(default_factory=list)
    clarifying_questions: list[str] = Field(default_factory=list)


class HLDNode(BaseModel):
    id: str
    label: str
    kind: Literal[
        "client",
        "cdn",
        "gateway",
        "service",
        "worker",
        "sandbox",
        "database",
        "cache",
        "queue",
        "object_store",
        "external",
    ]
    technology: str
    layer: Literal["edge", "compute", "data", "async", "external"]
    responsibilities: list[str] = Field(default_factory=list)
    justification: str = ""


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
    one_to_one: bool = False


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
    operation_ids: list[str] = Field(default_factory=list)
    request_schema: dict[str, str] = Field(default_factory=dict)
    response_schema: dict[str, str] = Field(default_factory=dict)


class APISpec(BaseModel):
    base_path: str = "/api/v1"
    endpoints: list[EndpointSpec]


class NarrativeSpec(BaseModel):
    tradeoffs: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)
    review_findings: list[str] = Field(default_factory=list)


class ArchitectureSpec(BaseModel):
    title: str
    summary: str
    actors: list[str] = Field(default_factory=list)
    actor_shares: dict[str, float] = Field(default_factory=dict)
    workload_needs: list[WorkloadNeed] = Field(default_factory=list)
    operations: list[OperationSpec] = Field(default_factory=list)
    scale_metrics: ScaleMetrics
    hld: HLDSpec
    erd: ERDSpec
    lld: LLDSpec
    api: APISpec
    tradeoffs: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)
    review_findings: list[str] = Field(default_factory=list)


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
