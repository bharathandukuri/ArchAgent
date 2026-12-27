import yaml

from app.compilers import compile_all
from app.compilers.mermaid_sanitizer import (
    sanitize_erd_type,
    sanitize_mermaid_id,
    sanitize_mermaid_label,
    sanitize_sequence_message,
)
from app.schemas.spec import ColumnSpec, HLDEdge, HLDNode, TableSpec


def test_mermaid_sanitizer_handles_reserved_words_and_special_chars():
    assert sanitize_mermaid_id("end") == "node_end"
    assert sanitize_mermaid_id("subgraph") == "node_subgraph"
    assert sanitize_mermaid_id("auth service (v2)") == "auth_service_v2"
    assert sanitize_mermaid_id("123svc") == "n_123svc"

    label = sanitize_mermaid_label('User "Auth" [Gateway] (v1)\nLine2')
    assert '"' not in label
    assert "[" not in label
    assert "]" not in label
    assert "\n" not in label

    assert sanitize_erd_type("varchar(255)") == "varchar_255"
    assert sanitize_erd_type("decimal(10, 2)") == "decimal_10_2"
    assert sanitize_erd_type("timestamp with time zone") == "timestamp_with_time_zone"

    msg = sanitize_sequence_message("POST /users: create; new\nuser")
    assert "\n" not in msg
    assert ";" not in msg


def test_compile_all_produces_consistent_artifacts(sample_spec):
    artifacts = compile_all(sample_spec)

    # 1. HLD Mermaid
    assert artifacts.hld_mermaid.startswith("flowchart TD")
    assert "shortener_svc" in artifacts.hld_mermaid
    assert "subgraph" in artifacts.hld_mermaid

    # 2. Sequence Mermaid
    assert len(artifacts.sequence_diagrams) == 1
    seq = artifacts.sequence_diagrams[0]
    assert seq.code.startswith("sequenceDiagram")
    assert "participant client" in seq.code
    assert "shortener_svc-->>client: 302 Location" in seq.code

    # 3. ERD Mermaid
    assert artifacts.erd_mermaid.startswith("erDiagram")
    assert "short_urls {" in artifacts.erd_mermaid
    assert "varchar_255 email UK" in artifacts.erd_mermaid
    assert "users ||--o{ short_urls" in artifacts.erd_mermaid

    # 4. Postgres SQL DDL
    assert "CREATE TABLE IF NOT EXISTS users" in artifacts.sql_ddl
    assert "CREATE TABLE IF NOT EXISTS short_urls" in artifacts.sql_ddl
    assert "REFERENCES users(id)" in artifacts.sql_ddl
    assert "CREATE INDEX" in artifacts.sql_ddl

    # 5. OpenAPI 3.1 YAML parses cleanly
    parsed_openapi = yaml.safe_load(artifacts.openapi_yaml)
    assert parsed_openapi["openapi"] == "3.1.0"
    assert "/api/v1/urls" in parsed_openapi["paths"]
    assert "post" in parsed_openapi["paths"]["/api/v1/urls"]

    # 6. Markdown ADR doc includes KaTeX math, assumed scale callout, inline mermaid & tables
    md = artifacts.markdown_doc
    assert "# URL Shortener" in md
    assert "> [!WARNING] Assumed Scale Parameters" in md
    assert "$$" in md
    assert "```mermaid" in md
    assert "/api/v1/urls" in md


def test_compile_hld_handles_reserved_node_id_collision(sample_spec):
    # Ensure a node literally named 'end' compiles safely without Mermaid syntax breakage
    sample_spec.hld.nodes.append(
        HLDNode(
            id="end",
            label="End Sink [Audit]",
            kind="external",
            technology="S3",
            layer="external",
            responsibilities=["Archive"],
        )
    )
    sample_spec.hld.edges.append(
        HLDEdge(source="shortener_svc", target="end", protocol="HTTPS", label="Archive")
    )
    artifacts = compile_all(sample_spec)
    assert "node_end[" in artifacts.hld_mermaid
    assert "shortener_svc -->|" in artifacts.hld_mermaid
    assert "-->|HTTPS: Archive| node_end" in artifacts.hld_mermaid


def test_compile_erd_handles_complex_postgres_types(sample_spec):
    sample_spec.erd.tables.append(
        TableSpec(
            name="audit_logs",
            columns=[
                ColumnSpec(name="id", data_type="bigserial", primary_key=True),
                ColumnSpec(name="amount", data_type="numeric(12, 2)", nullable=False),
            ],
            foreign_keys=[],
        )
    )
    artifacts = compile_all(sample_spec)
    assert "numeric_12_2 amount" in artifacts.erd_mermaid
    assert "amount numeric(12, 2) NOT NULL" in artifacts.sql_ddl
