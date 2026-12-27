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

    # 4. Postgres SQL DDL (quoted identifiers, deferred ALTER TABLE FKs)
    assert 'CREATE TABLE IF NOT EXISTS "users"' in artifacts.sql_ddl
    assert 'CREATE TABLE IF NOT EXISTS "short_urls"' in artifacts.sql_ddl
    assert 'ALTER TABLE "short_urls" ADD CONSTRAINT "fk_short_urls_user_id" FOREIGN KEY ("user_id") REFERENCES "users" ("id");' in artifacts.sql_ddl
    assert "CREATE INDEX" in artifacts.sql_ddl

    # 5. OpenAPI 3.1 YAML parses cleanly and declares path params
    parsed_openapi = yaml.safe_load(artifacts.openapi_yaml)
    assert parsed_openapi["openapi"] == "3.1.0"
    assert "/api/v1/urls" in parsed_openapi["paths"]
    assert "post" in parsed_openapi["paths"]["/api/v1/urls"]
    get_url_op = parsed_openapi["paths"]["/api/v1/urls/{code}"]["get"]
    assert get_url_op["parameters"] == [
        {"name": "code", "in": "path", "required": True, "schema": {"type": "string"}}
    ]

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
    assert '"amount" numeric(12, 2) NOT NULL' in artifacts.sql_ddl


def test_sql_ddl_defers_fks_for_order_and_cycles_quotes_reserved_and_handles_composite_pk():
    from app.compilers.sql_compiler import compile_sql_ddl
    from app.schemas.spec import ERDSpec, ForeignKeySpec

    # Declare child 'order' before parent 'user', include cycle, reserved names, and composite PK
    erd = ERDSpec(
        tables=[
            TableSpec(
                name="order",
                columns=[
                    ColumnSpec(name="id", data_type="bigint", primary_key=True),
                    ColumnSpec(name="user", data_type="bigint", nullable=False),
                ],
                foreign_keys=[
                    ForeignKeySpec(column="user", references_table="user", references_column="id")
                ],
            ),
            TableSpec(
                name="user",
                columns=[
                    ColumnSpec(name="id", data_type="bigint", primary_key=True),
                    ColumnSpec(name="last_order_id", data_type="bigint", nullable=True),
                ],
                foreign_keys=[
                    ForeignKeySpec(
                        column="last_order_id", references_table="order", references_column="id"
                    )
                ],
            ),
            TableSpec(
                name="order_item",
                columns=[
                    ColumnSpec(name="order_id", data_type="bigint", primary_key=True),
                    ColumnSpec(name="product_id", data_type="bigint", primary_key=True),
                    ColumnSpec(name="qty", data_type="int", nullable=False),
                ],
                foreign_keys=[],
            ),
        ]
    )

    ddl = compile_sql_ddl(erd)
    # Quoted reserved identifiers
    assert 'CREATE TABLE IF NOT EXISTS "order"' in ddl
    assert 'CREATE TABLE IF NOT EXISTS "user"' in ddl
    assert '"user" bigint NOT NULL' in ddl
    # Composite primary key emitted as one table constraint, not per column
    assert 'PRIMARY KEY ("order_id", "product_id")' in ddl
    assert '"order_id" bigint PRIMARY KEY' not in ddl
    # All CREATE TABLEs appear before ALTER TABLE foreign keys
    last_create_idx = ddl.rfind("CREATE TABLE IF NOT EXISTS")
    first_alter_idx = ddl.find("ALTER TABLE")
    assert first_alter_idx > last_create_idx
    assert 'ALTER TABLE "order" ADD CONSTRAINT "fk_order_user" FOREIGN KEY ("user") REFERENCES "user" ("id");' in ddl
    assert 'ALTER TABLE "user" ADD CONSTRAINT "fk_user_last_order_id" FOREIGN KEY ("last_order_id") REFERENCES "order" ("id");' in ddl


def test_openapi_compiler_declares_all_path_parameters():
    from app.compilers.openapi_compiler import compile_openapi_yaml
    from app.schemas.spec import APISpec, EndpointSpec

    api = APISpec(
        base_path="/api/v1",
        endpoints=[
            EndpointSpec(
                method="GET",
                path="/orgs/{org_id}/projects/{project_id}",
                summary="Get org project",
                service_id="svc",
                tables_touched=["projects"],
            )
        ],
    )
    parsed = yaml.safe_load(compile_openapi_yaml("Demo", "Summary", api))
    params = parsed["paths"]["/api/v1/orgs/{org_id}/projects/{project_id}"]["get"]["parameters"]
    assert params == [
        {"name": "org_id", "in": "path", "required": True, "schema": {"type": "string"}},
        {"name": "project_id", "in": "path", "required": True, "schema": {"type": "string"}},
    ]
