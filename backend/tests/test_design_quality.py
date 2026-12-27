import pytest

from app.compilers.openapi_compiler import compile_openapi_yaml, normalize_api_path
from app.schemas.sizing import build_initial_scale_metrics
from app.schemas.spec import (
    APISpec,
    ColumnSpec,
    EndpointSpec,
    ERDSpec,
    ForeignKeySpec,
    HLDEdge,
    HLDNode,
    HLDSpec,
    OperationsSpec,
    OperationSpec,
    TableSpec,
    UserGivenScale,
)
from app.validators.spec_validator import (
    SpecValidationError,
    validate_api,
    validate_erd,
    validate_hld,
    validate_narrative,
    validate_operations,
)


def test_fault_1_erd_rejects_unique_status_role_type_fk_and_missing_fks():
    # Reject multi-table schema with zero foreign keys
    erd_no_fks = ERDSpec(
        tables=[
            TableSpec(name="users", columns=[ColumnSpec(name="id", data_type="uuid", primary_key=True)]),
            TableSpec(name="assessments", columns=[ColumnSpec(name="id", data_type="uuid", primary_key=True)]),
        ]
    )
    with pytest.raises(SpecValidationError, match="foreign key relationships"):
        validate_erd(erd_no_fks)

    # Reject UNIQUE on role / status / session_type and non-one-to-one FK
    for bad_col in ("role", "status", "session_type"):
        erd_bad_unique = ERDSpec(
            tables=[
                TableSpec(
                    name="users",
                    columns=[
                        ColumnSpec(name="id", data_type="uuid", primary_key=True),
                        ColumnSpec(name=bad_col, data_type="text", unique=True),
                    ],
                ),
                TableSpec(
                    name="submissions",
                    columns=[
                        ColumnSpec(name="id", data_type="uuid", primary_key=True),
                        ColumnSpec(name="user_id", data_type="uuid"),
                    ],
                    foreign_keys=[
                        ForeignKeySpec(column="user_id", references_table="users", references_column="id")
                    ],
                ),
            ]
        )
        with pytest.raises(SpecValidationError, match="status/type/role"):
            validate_erd(erd_bad_unique)

    # Reject UNIQUE on regular FK unless one_to_one=True
    erd_fk_unique = ERDSpec(
        tables=[
            TableSpec(name="users", columns=[ColumnSpec(name="id", data_type="uuid", primary_key=True)]),
            TableSpec(
                name="profiles",
                columns=[
                    ColumnSpec(name="id", data_type="uuid", primary_key=True),
                    ColumnSpec(name="user_id", data_type="uuid", unique=True),
                ],
                foreign_keys=[
                    ForeignKeySpec(
                        column="user_id",
                        references_table="users",
                        references_column="id",
                        one_to_one=False,
                    )
                ],
            ),
        ]
    )
    with pytest.raises(SpecValidationError, match="one_to_one"):
        validate_erd(erd_fk_unique)

    # Allow UNIQUE FK when declared one_to_one=True
    erd_fk_one_to_one = ERDSpec(
        tables=[
            TableSpec(name="users", columns=[ColumnSpec(name="id", data_type="uuid", primary_key=True)]),
            TableSpec(
                name="profiles",
                columns=[
                    ColumnSpec(name="id", data_type="uuid", primary_key=True),
                    ColumnSpec(name="user_id", data_type="uuid", unique=True),
                ],
                foreign_keys=[
                    ForeignKeySpec(
                        column="user_id",
                        references_table="users",
                        references_column="id",
                        one_to_one=True,
                    )
                ],
            ),
        ]
    )
    assert validate_erd(erd_fk_one_to_one) == {"users", "profiles"}


def test_fault_2_openapi_paths_never_repeat_base_path():
    rel, full = normalize_api_path("/api/v1", "/api/v1/api/v1/submissions/{id}")
    assert rel == "/submissions/{id}"
    assert full == "/api/v1/submissions/{id}"

    api = APISpec(
        base_path="/api/v1",
        endpoints=[
            EndpointSpec(
                method="POST",
                path="/api/v1/api/v1/submissions",
                summary="Submit code",
                service_id="api",
                tables_touched=["submissions"],
                operation_ids=["submit_code"],
            )
        ],
    )
    validate_api(api, {"api"}, {"submissions"}, valid_operation_ids={"submit_code"})
    assert api.endpoints[0].path == "/submissions"

    yaml_text = compile_openapi_yaml("Interview Platform", "Desc", api)
    assert "/api/v1/submissions:" in yaml_text
    assert "/api/v1/api/v1" not in yaml_text


def test_fault_3_narrative_rejects_placeholders_and_short_text():
    with pytest.raises(SpecValidationError, match="placeholder or too short"):
        validate_narrative(["..."], ["Valid failure risk with database failover and automated backups configured."])

    with pytest.raises(SpecValidationError, match="placeholder or too short"):
        validate_narrative(["Too short"], ["Valid failure risk with database failover and automated backups configured."])

    validate_narrative(
        ["Asynchronous worker queue decouples code execution latency from HTTP API response times."],
        ["Untrusted code infinite loops mitigated by cgroups CPU and memory limits inside sandboxes."],
    )


def test_fault_4_and_5_actor_shares_and_concurrent_users_sizing():
    ops_spec = OperationsSpec(
        actors=["Candidate", "Interviewer", "Admin"],
        actor_shares={"Candidate": 0.9, "Interviewer": 0.09, "Admin": 0.01},
        proposed_dau=10_000,
        proposed_dau_reason="Hiring platform campus drives",
        operations=[
            OperationSpec(id="login", name="Login", actor="Candidate", kind="read", calls_per_user_per_day=2, payload_kb=2, data_type="auth"),
            OperationSpec(id="view_q", name="View Questions", actor="Candidate", kind="read", calls_per_user_per_day=10, payload_kb=5, data_type="mcq"),
            OperationSpec(id="submit_code", name="Submit Code", actor="Candidate", kind="write", calls_per_user_per_day=5, payload_kb=16, data_type="code"),
            OperationSpec(id="create_assessment", name="Create Assessment", actor="Admin", kind="write", calls_per_user_per_day=1, payload_kb=8, data_type="metadata"),
            OperationSpec(id="review_sub", name="Review Submission", actor="Interviewer", kind="read", calls_per_user_per_day=5, payload_kb=16, data_type="code"),
        ],
    )
    validate_operations(ops_spec)

    # Admin calls_per_user_per_day=1 applies to 10,000 * 0.01 = 100 admins, NOT 10,000 DAU
    scale = build_initial_scale_metrics(UserGivenScale(concurrent_users=500), ops_spec)
    assert scale.concurrent_users == 500
    assert scale.provenance["concurrent_users"] == "given"
    assert scale.peak_rps >= 250.0  # Sized from 500 concurrent users

    # Expected daily calls with actor shares:
    # Candidate (9,000): (2+10+5)*9000 = 153,000
    # Interviewer (900): 5*900 = 4,500
    # Admin (100): 1*100 = 100 -> total 157,600 / 86400 = 1.82 avg RPS
    assert scale.avg_rps == round(157_600 / 86_400, 2)


def test_fault_6_workload_needs_require_sandbox_worker_queue_even_at_low_rps():
    simple_hld = HLDSpec(
        nodes=[
            HLDNode(id="gateway", label="Gateway", kind="gateway", technology="Nginx", layer="edge"),
            HLDNode(id="db", label="Postgres", kind="database", technology="Postgres", layer="data"),
        ],
        edges=[HLDEdge(source="gateway", target="db", protocol="SQL", label="Query")],
    )
    # Without workload_needs, 2 nodes are valid
    validate_hld(simple_hld)

    # With untrusted_code workload need, simple gateway+db MUST be rejected
    with pytest.raises(SpecValidationError, match="untrusted_code"):
        validate_hld(simple_hld, workload_needs=["untrusted_code"])

    coding_hld = HLDSpec(
        nodes=[
            HLDNode(id="gateway", label="Gateway", kind="gateway", technology="Nginx", layer="edge"),
            HLDNode(id="api", label="API Service", kind="service", technology="FastAPI", layer="compute"),
            HLDNode(id="exec_queue", label="Execution Queue", kind="queue", technology="Redis Streams", layer="async", justification="Queues untrusted_code jobs for 500 concurrent users"),
            HLDNode(id="exec_worker", label="Execution Worker", kind="worker", technology="Go Worker", layer="compute", justification="Consumes untrusted_code jobs from exec_queue"),
            HLDNode(id="code_sandbox", label="Code Sandbox", kind="sandbox", technology="Firecracker", layer="compute", justification="Isolates untrusted_code execution in microVMs"),
            HLDNode(id="db", label="Postgres", kind="database", technology="Postgres", layer="data"),
        ],
        edges=[
            HLDEdge(source="gateway", target="api", protocol="HTTP", label="Route"),
            HLDEdge(source="api", target="db", protocol="SQL", label="Persist"),
            HLDEdge(source="api", target="exec_queue", protocol="TCP", label="Enqueue", async_flow=True),
            HLDEdge(source="exec_queue", target="exec_worker", protocol="TCP", label="Dispatch", async_flow=True),
            HLDEdge(source="exec_worker", target="code_sandbox", protocol="gRPC", label="Run code"),
        ],
    )
    validate_hld(coding_hld, workload_needs=["untrusted_code"])


def test_fault_7_payload_sanity_rejects_500kb_code_submission():
    bad_ops = [
        OperationSpec(
            id="submit_code",
            name="Submit Code",
            actor="Candidate",
            kind="write",
            calls_per_user_per_day=3,
            payload_kb=500.0,
            data_type="code",
        )
    ]
    with pytest.raises(SpecValidationError, match="exceeds realistic limit"):
        validate_operations(bad_ops)


def test_fault_8_every_write_operation_must_map_to_backing_table():
    erd = ERDSpec(
        tables=[
            TableSpec(
                name="assessments",
                columns=[
                    ColumnSpec(name="id", data_type="uuid", primary_key=True),
                    ColumnSpec(name="title", data_type="text"),
                ],
            ),
            TableSpec(
                name="submissions",
                columns=[
                    ColumnSpec(name="id", data_type="uuid", primary_key=True),
                    ColumnSpec(name="assessment_id", data_type="uuid"),
                    ColumnSpec(name="source_code", data_type="text"),
                ],
                foreign_keys=[
                    ForeignKeySpec(column="assessment_id", references_table="assessments", references_column="id")
                ],
            ),
        ]
    )
    ops = [
        OperationSpec(
            id="submit_mcq_answer",
            name="Submit MCQ Answer",
            actor="Candidate",
            kind="write",
            calls_per_user_per_day=5,
            payload_kb=2.0,
            data_type="mcq",
        ),
        OperationSpec(
            id="save_test_case",
            name="Create Test Case",
            actor="Interviewer",
            kind="write",
            calls_per_user_per_day=2,
            payload_kb=4.0,
            data_type="metadata",
        ),
    ]
    api = APISpec(
        base_path="/api/v1",
        endpoints=[
            EndpointSpec(
                method="POST",
                path="/submissions/mcq",
                summary="Save MCQ",
                service_id="api",
                tables_touched=["submissions"],
                operation_ids=["submit_mcq_answer"],
            ),
            EndpointSpec(
                method="POST",
                path="/test-cases",
                summary="Save Test Case",
                service_id="api",
                tables_touched=["assessments"],
                operation_ids=["save_test_case"],
            ),
        ],
    )
    with pytest.raises(SpecValidationError, match="no backing MCQ"):
        validate_erd(erd, operations=ops)

    with pytest.raises(SpecValidationError, match="no backing MCQ"):
        validate_api(
            api,
            {"api"},
            {"assessments", "submissions"},
            valid_operation_ids={"submit_mcq_answer", "save_test_case"},
            operations=ops,
            erd=erd,
        )


def test_non_interview_domains_food_delivery_and_attendance_pass_validation():
    from app.compilers import compile_all
    from app.schemas.sizing import build_initial_scale_metrics
    from app.validators.spec_validator import validate_architecture_spec
    from app.schemas.spec import (
        ArchitectureSpec,
        LLDSpec,
        SequenceFlow,
        SequenceStep,
        UserGivenScale,
    )

    # 1. Food delivery domain with promo_code, support post_question, courier actors
    food_ops = OperationsSpec(
        actors=["Customer", "Courier", "Restaurant Staff", "Admin"],
        actor_shares={"Customer": 0.78, "Courier": 0.14, "Restaurant Staff": 0.07, "Admin": 0.01},
        proposed_dau=50_000,
        proposed_dau_reason="Mid-size regional food delivery marketplace",
        operations=[
            OperationSpec(
                id="apply_promo_code",
                name="Apply Promo Code",
                actor="Customer",
                kind="write",
                calls_per_user_per_day=1,
                payload_kb=150.0,  # Must NOT be capped as source code
                data_type="metadata",
            ),
            OperationSpec(
                id="post_support_question",
                name="Post Order Support Question",
                actor="Customer",
                kind="write",
                calls_per_user_per_day=1,
                payload_kb=8.0,  # Must NOT trigger MCQ table keyword rule
                data_type="text",
            ),
            OperationSpec(
                id="update_courier_location",
                name="Update Courier GPS",
                actor="Courier",
                kind="write",
                calls_per_user_per_day=60,
                payload_kb=1.0,
                data_type="metadata",
            ),
            OperationSpec(
                id="browse_menu",
                name="Browse Menu",
                actor="Customer",
                kind="read",
                calls_per_user_per_day=12,
                payload_kb=16.0,
                data_type="metadata",
            ),
            OperationSpec(
                id="track_delivery",
                name="Track Live Order",
                actor="Customer",
                kind="read",
                calls_per_user_per_day=8,
                payload_kb=4.0,
                data_type="metadata",
            ),
        ],
    )
    validate_operations(food_ops)
    food_scale = build_initial_scale_metrics(UserGivenScale(), food_ops)
    food_spec = ArchitectureSpec(
        title="Food Delivery Marketplace",
        summary="On-demand food ordering and live courier dispatch.",
        actors=food_ops.actors,
        actor_shares=food_ops.actor_shares,
        workload_needs=["realtime"],
        operations=food_ops.operations,
        scale_metrics=food_scale,
        hld=HLDSpec(
            nodes=[
                HLDNode(id="api", label="API Service", kind="service", technology="FastAPI", layer="compute"),
                HLDNode(id="ws_hub", label="Realtime Dispatch Hub", kind="cache", technology="Redis PubSub", layer="async", justification="Streams live courier GPS for realtime workload_needs"),
                HLDNode(id="db", label="Postgres", kind="database", technology="Postgres", layer="data"),
            ],
            edges=[
                HLDEdge(source="api", target="db", protocol="SQL", label="Persist orders"),
                HLDEdge(source="api", target="ws_hub", protocol="TCP", label="Publish GPS", async_flow=True),
            ],
        ),
        erd=ERDSpec(
            tables=[
                TableSpec(
                    name="orders",
                    columns=[
                        ColumnSpec(name="id", data_type="uuid", primary_key=True),
                        ColumnSpec(name="promo_code", data_type="text"),
                    ],
                ),
                TableSpec(
                    name="support_tickets",
                    columns=[
                        ColumnSpec(name="id", data_type="uuid", primary_key=True),
                        ColumnSpec(name="order_id", data_type="uuid"),
                        ColumnSpec(name="body", data_type="text"),
                    ],
                    foreign_keys=[ForeignKeySpec(column="order_id", references_table="orders", references_column="id")],
                    indexes=["order_id"],
                ),
            ]
        ),
        lld=LLDSpec(
            sequence_flows=[
                SequenceFlow(
                    name="Dispatch Update",
                    description="Stream courier GPS coordinates to customers",
                    steps=[SequenceStep(from_id="api", to_id="ws_hub", message="Broadcast location")],
                )
            ]
        ),
        api=APISpec(
            base_path="/api/v1",
            endpoints=[
                EndpointSpec(method="POST", path="/orders/promo", summary="Apply promo", service_id="api", tables_touched=["orders"], operation_ids=["apply_promo_code"]),
                EndpointSpec(method="POST", path="/support", summary="Open support ticket", service_id="api", tables_touched=["support_tickets"], operation_ids=["post_support_question"]),
                EndpointSpec(method="POST", path="/couriers/location", summary="Update GPS", service_id="api", tables_touched=["orders"], operation_ids=["update_courier_location"]),
                EndpointSpec(method="GET", path="/menus", summary="List menu", service_id="api", tables_touched=["orders"], operation_ids=["browse_menu"]),
                EndpointSpec(method="GET", path="/orders/track", summary="Track order", service_id="api", tables_touched=["orders"], operation_ids=["track_delivery"]),
            ],
        ),
        tradeoffs=["Redis PubSub broadcasts courier coordinates at low latency with ephemeral delivery guarantees."],
        risks=["Postgres location logs may grow quickly without table partitioning by month."],
    )
    validate_architecture_spec(food_spec)
    assert compile_all(food_spec).sql_ddl

    # 2. Employee / college attendance app where primary actor is Staff (0.9) and ops contain course_code / author
    attendance_ops = OperationsSpec(
        actors=["Staff", "Coordinator"],
        actor_shares={"Staff": 0.9, "Coordinator": 0.1},
        proposed_dau=2_000,
        proposed_dau_reason="University department staff attendance portal",
        operations=[
            OperationSpec(
                id="record_course_code_checkin",
                name="Record Course Code Check-in",
                actor="Staff",
                kind="write",
                calls_per_user_per_day=4,
                payload_kb=48.0,  # Must NOT trip 32 KB mcq/auth limit from 'checkin'
                data_type="metadata",
            ),
            OperationSpec(
                id="create_author_note",
                name="Create Author Note",
                actor="Coordinator",
                kind="write",
                calls_per_user_per_day=1,
                payload_kb=64.0,  # Must NOT trip 32 KB limit from substring 'auth' in 'author'
                data_type="metadata",
            ),
            OperationSpec(
                id="list_sessions",
                name="List Attendance Sessions",
                actor="Staff",
                kind="read",
                calls_per_user_per_day=3,
                payload_kb=8.0,
                data_type="metadata",
            ),
            OperationSpec(
                id="export_roster",
                name="Export Attendance Roster",
                actor="Coordinator",
                kind="read",
                calls_per_user_per_day=1,
                payload_kb=128.0,
                data_type="metadata",
            ),
            OperationSpec(
                id="mark_absent",
                name="Mark Student Absent",
                actor="Staff",
                kind="write",
                calls_per_user_per_day=5,
                payload_kb=2.0,
                data_type="metadata",
            ),
        ],
    )
    validate_operations(attendance_ops)
