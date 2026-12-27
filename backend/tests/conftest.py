import pytest
import asyncpg

from app.config import Settings
from app.schemas.spec import (
    APISpec,
    ArchitectureSpec,
    ColumnSpec,
    EndpointSpec,
    ERDSpec,
    ForeignKeySpec,
    HLDEdge,
    HLDNode,
    HLDSpec,
    LLDSpec,
    OperationSpec,
    ScaleMetrics,
    SequenceFlow,
    SequenceStep,
    TableSpec,
)


@pytest.fixture
def sample_scale_metrics() -> ScaleMetrics:
    return ScaleMetrics(
        dau=1_000_000,
        dau_reason="Provided in requirements",
        avg_rps=1_500.0,
        peak_rps=6_000.0,
        read_write_ratio="100:1",
        avg_payload_kb=2.0,
        daily_storage_gb=2.47,
        retention_years=5,
        p99_latency_ms=80,
        availability_sla="99.95%",
        provenance={
            "dau": "given",
            "avg_rps": "calculated",
            "peak_rps": "calculated",
            "read_write_ratio": "calculated",
            "avg_payload_kb": "calculated",
            "daily_storage_gb": "calculated",
            "retention_years": "assumed",
            "p99_latency_ms": "given",
            "availability_sla": "given",
        },
        assumed_fields=["retention_years"],
    )


@pytest.fixture
def sample_operations() -> list[OperationSpec]:
    return [
        OperationSpec(
            id="create_short_url",
            name="Create short URL",
            actor="User",
            kind="write",
            calls_per_user_per_day=1.0,
            payload_kb=1.5,
        ),
        OperationSpec(
            id="resolve_short_url",
            name="Resolve short URL",
            actor="Visitor",
            kind="read",
            calls_per_user_per_day=100.0,
            payload_kb=0.5,
        ),
        OperationSpec(
            id="view_url_stats",
            name="View URL analytics",
            actor="User",
            kind="read",
            calls_per_user_per_day=2.0,
            payload_kb=4.0,
        ),
        OperationSpec(
            id="list_user_urls",
            name="List user URLs",
            actor="User",
            kind="read",
            calls_per_user_per_day=3.0,
            payload_kb=6.0,
        ),
        OperationSpec(
            id="delete_short_url",
            name="Delete short URL",
            actor="User",
            kind="write",
            calls_per_user_per_day=0.2,
            payload_kb=0.5,
        ),
    ]


@pytest.fixture
def sample_hld() -> HLDSpec:
    return HLDSpec(
        nodes=[
            HLDNode(
                id="client",
                label="Web & Mobile Clients",
                kind="client",
                technology="HTTPS",
                layer="edge",
                responsibilities=["Send shorten and redirect requests"],
            ),
            HLDNode(
                id="gateway",
                label="API Gateway",
                kind="gateway",
                technology="Envoy",
                layer="edge",
                responsibilities=["Rate limiting", "TLS termination"],
            ),
            HLDNode(
                id="shortener_svc",
                label="Shortener Service",
                kind="service",
                technology="FastAPI",
                layer="compute",
                responsibilities=["Generate base62 codes", "Resolve redirects"],
            ),
            HLDNode(
                id="redis_cache",
                label="Redis Cache",
                kind="cache",
                technology="Redis 7",
                layer="data",
                responsibilities=["Hot URL lookup cache"],
                justification="Peak 6,000 RPS and 100:1 read/write ratio require caching to keep p99 < 80ms.",
            ),
            HLDNode(
                id="postgres_db",
                label="Primary Postgres",
                kind="database",
                technology="PostgreSQL 16",
                layer="data",
                responsibilities=["Durable URL mappings"],
            ),
        ],
        edges=[
            HLDEdge(source="client", target="gateway", protocol="HTTPS", label="Requests"),
            HLDEdge(source="gateway", target="shortener_svc", protocol="HTTP/2", label="Route"),
            HLDEdge(source="shortener_svc", target="redis_cache", protocol="RESP", label="Cache lookup"),
            HLDEdge(source="shortener_svc", target="postgres_db", protocol="TCP", label="Persist & fallback"),
        ],
    )


@pytest.fixture
def sample_erd() -> ERDSpec:
    return ERDSpec(
        tables=[
            TableSpec(
                name="users",
                columns=[
                    ColumnSpec(name="id", data_type="uuid", primary_key=True),
                    ColumnSpec(name="email", data_type="varchar(255)", unique=True),
                    ColumnSpec(name="created_at", data_type="timestamptz"),
                ],
                foreign_keys=[],
            ),
            TableSpec(
                name="short_urls",
                columns=[
                    ColumnSpec(name="id", data_type="bigint", primary_key=True),
                    ColumnSpec(name="short_code", data_type="varchar(16)", unique=True, indexed=True),
                    ColumnSpec(name="long_url", data_type="text"),
                    ColumnSpec(name="user_id", data_type="uuid", nullable=True, indexed=True),
                    ColumnSpec(name="created_at", data_type="timestamptz"),
                ],
                foreign_keys=[
                    ForeignKeySpec(
                        column="user_id",
                        references_table="users",
                        references_column="id",
                    )
                ],
            ),
        ]
    )


@pytest.fixture
def sample_lld() -> LLDSpec:
    return LLDSpec(
        sequence_flows=[
            SequenceFlow(
                name="Resolve Short URL",
                description="Cache-aside lookup for redirect",
                steps=[
                    SequenceStep(from_id="client", to_id="gateway", message="GET /abc123"),
                    SequenceStep(from_id="gateway", to_id="shortener_svc", message="Forward request"),
                    SequenceStep(from_id="shortener_svc", to_id="redis_cache", message="GET url:abc123"),
                    SequenceStep(
                        from_id="redis_cache",
                        to_id="shortener_svc",
                        message="Cache miss",
                        is_return=True,
                    ),
                    SequenceStep(from_id="shortener_svc", to_id="postgres_db", message="SELECT long_url"),
                    SequenceStep(
                        from_id="shortener_svc",
                        to_id="client",
                        message="302 Location",
                        is_return=True,
                    ),
                ],
            )
        ]
    )


@pytest.fixture
def sample_api() -> APISpec:
    return APISpec(
        base_path="/api/v1",
        endpoints=[
            EndpointSpec(
                method="POST",
                path="/urls",
                summary="Create a shortened URL",
                service_id="shortener_svc",
                auth_required=True,
                rate_limit_rpm=120,
                tables_touched=["short_urls", "users"],
                operation_ids=["create_short_url", "delete_short_url"],
                request_schema={"long_url": "string"},
                response_schema={"short_code": "string", "short_url": "string"},
            ),
            EndpointSpec(
                method="GET",
                path="/urls/{code}",
                summary="Resolve short code",
                service_id="shortener_svc",
                auth_required=False,
                rate_limit_rpm=6000,
                tables_touched=["short_urls"],
                operation_ids=["resolve_short_url", "view_url_stats", "list_user_urls"],
                request_schema={},
                response_schema={"long_url": "string"},
            ),
        ],
    )


@pytest.fixture
def sample_spec(
    sample_scale_metrics: ScaleMetrics,
    sample_operations: list[OperationSpec],
    sample_hld: HLDSpec,
    sample_erd: ERDSpec,
    sample_lld: LLDSpec,
    sample_api: APISpec,
) -> ArchitectureSpec:
    return ArchitectureSpec(
        title="URL Shortener",
        summary="High-throughput URL shortening and redirect platform.",
        actors=["User", "Visitor"],
        operations=sample_operations,
        scale_metrics=sample_scale_metrics,
        hld=sample_hld,
        erd=sample_erd,
        lld=sample_lld,
        api=sample_api,
        tradeoffs=["Cache-aside Redis reduces Postgres read QPS by 95%"],
        risks=["Hot-key traffic spikes on viral links"],
    )


@pytest.fixture
async def test_settings():
    """Provision and clean up an isolated archagent_test database so dev data stays clean."""
    admin_conn = await asyncpg.connect("postgresql://archagent:archagent@localhost:5432/postgres")
    try:
        exists = await admin_conn.fetchval(
            "SELECT 1 FROM pg_database WHERE datname = 'archagent_test'"
        )
        if not exists:
            await admin_conn.execute('CREATE DATABASE "archagent_test"')
    finally:
        await admin_conn.close()

    yield Settings(
        database_url="postgresql+asyncpg://archagent:archagent@localhost:5432/archagent_test",
        ollama_base_url="http://localhost:11434",
        ollama_model="qwen3:4b",
    )

    test_conn = await asyncpg.connect("postgresql://archagent:archagent@localhost:5432/archagent_test")
    try:
        await test_conn.execute(
            "DO $$ BEGIN "
            "IF to_regclass('public.projects') IS NOT NULL THEN "
            "TRUNCATE TABLE spec_versions, projects CASCADE; "
            "END IF; END $$;"
        )
    finally:
        await test_conn.close()
