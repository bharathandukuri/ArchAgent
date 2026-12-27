import pytest

from app.schemas.mutations import (
    AddEdgeOp,
    MutationBatch,
    MutationError,
    RemoveEdgeOp,
    RemoveEndpointOp,
    RemoveNodeOp,
    RemoveSequenceFlowOp,
    RemoveTableOp,
    UpdateScaleOp,
    UpsertEndpointOp,
    UpsertNodeOp,
    UpsertSequenceFlowOp,
    UpsertTableOp,
    apply_mutations,
)
from app.schemas.spec import (
    ColumnSpec,
    EndpointSpec,
    HLDEdge,
    HLDNode,
    SequenceFlow,
    SequenceStep,
    TableSpec,
)
from app.validators.spec_validator import SpecValidationError, validate_architecture_spec


def test_apply_mutations_upsert_node_and_add_edge(sample_spec):
    batch = MutationBatch(
        change_summary="Add Kafka queue and update existing node",
        operations=[
            UpsertNodeOp(
                node=HLDNode(
                    id="shortener_svc",
                    label="Shortener API v2",
                    kind="service",
                    technology="FastAPI + Uvicorn",
                    layer="compute",
                    responsibilities=["Generate base62 codes"],
                )
            ),
            UpsertNodeOp(
                node=HLDNode(
                    id="kafka_queue",
                    label="Kafka Event Bus",
                    kind="queue",
                    technology="Kafka",
                    layer="async",
                    responsibilities=["Buffer click events"],
                    justification="Buffers 6,000 peak RPS click events asynchronously.",
                )
            ),
            AddEdgeOp(
                edge=HLDEdge(
                    source="shortener_svc",
                    target="kafka_queue",
                    protocol="Kafka",
                    label="Publish click",
                    async_flow=True,
                )
            ),
        ],
    )
    updated = apply_mutations(sample_spec, batch)
    validate_architecture_spec(updated)
    assert any(n.id == "kafka_queue" for n in updated.hld.nodes)
    assert next(n for n in updated.hld.nodes if n.id == "shortener_svc").label == "Shortener API v2"
    assert not any(n.id == "kafka_queue" for n in sample_spec.hld.nodes)


def test_apply_mutations_remove_node_cleans_edges_steps_and_endpoints(sample_spec):
    # Removing redis_cache cleans incident edges AND sequence steps referencing redis_cache
    batch = MutationBatch(
        change_summary="Remove redis cache",
        operations=[RemoveNodeOp(node_id="redis_cache")],
    )
    updated = apply_mutations(sample_spec, batch)
    assert not any(n.id == "redis_cache" for n in updated.hld.nodes)
    assert not any(e.target == "redis_cache" or e.source == "redis_cache" for e in updated.hld.edges)
    assert all(
        step.from_id != "redis_cache" and step.to_id != "redis_cache"
        for flow in updated.lld.sequence_flows
        for step in flow.steps
    )
    # Revalidation passes cleanly because dangling references were cleaned up
    validate_architecture_spec(updated)

    # Removing an auxiliary service cleans its edges, sequence steps, and endpoints, then revalidates
    with_aux = apply_mutations(
        sample_spec,
        MutationBatch(
            change_summary="Add analytics_svc",
            operations=[
                UpsertNodeOp(
                    node=HLDNode(
                        id="analytics_svc",
                        label="Analytics",
                        kind="service",
                        technology="FastAPI",
                        layer="compute",
                        responsibilities=["Stats"],
                    )
                ),
                AddEdgeOp(
                    edge=HLDEdge(
                        source="gateway", target="analytics_svc", protocol="HTTP", label="Route"
                    )
                ),
                UpsertEndpointOp(
                    endpoint=EndpointSpec(
                        method="GET",
                        path="/analytics",
                        summary="Get stats",
                        service_id="analytics_svc",
                        tables_touched=["short_urls"],
                    )
                ),
            ],
        ),
    )
    validate_architecture_spec(with_aux)

    removed_aux = apply_mutations(
        with_aux,
        MutationBatch(
            change_summary="Remove analytics_svc",
            operations=[RemoveNodeOp(node_id="analytics_svc")],
        ),
    )
    assert not any(n.id == "analytics_svc" for n in removed_aux.hld.nodes)
    assert not any(ep.service_id == "analytics_svc" for ep in removed_aux.api.endpoints)
    validate_architecture_spec(removed_aux)

    # Removing shortener_svc strips all its endpoints and fails revalidation
    svc_updated = apply_mutations(
        sample_spec,
        MutationBatch(
            change_summary="Remove shortener_svc",
            operations=[RemoveNodeOp(node_id="shortener_svc")],
        ),
    )
    assert svc_updated.api.endpoints == []
    with pytest.raises(SpecValidationError):
        validate_architecture_spec(svc_updated)


def test_apply_mutations_remove_table_cleans_fks_and_tables_touched(sample_spec):
    batch = MutationBatch(
        change_summary="Remove users table",
        operations=[RemoveTableOp(table_name="users")],
    )
    updated = apply_mutations(sample_spec, batch)
    assert not any(t.name == "users" for t in updated.erd.tables)
    short_urls = next(t for t in updated.erd.tables if t.name == "short_urls")
    assert short_urls.foreign_keys == []
    assert all("users" not in ep.tables_touched for ep in updated.api.endpoints)
    validate_architecture_spec(updated)


def test_apply_mutations_remove_sequence_flow(sample_spec):
    # Add a second flow then remove the first
    added = apply_mutations(
        sample_spec,
        MutationBatch(
            change_summary="Add second flow",
            operations=[
                UpsertSequenceFlowOp(
                    flow=SequenceFlow(
                        name="Create Short URL",
                        description="Create",
                        steps=[SequenceStep(from_id="client", to_id="gateway", message="POST")],
                    )
                )
            ],
        ),
    )
    removed = apply_mutations(
        added,
        MutationBatch(
            change_summary="Remove Resolve Short URL flow",
            operations=[RemoveSequenceFlowOp(name="Resolve Short URL")],
        ),
    )
    validate_architecture_spec(removed)
    assert [f.name for f in removed.lld.sequence_flows] == ["Create Short URL"]

    with pytest.raises(MutationError, match="Missing Flow"):
        apply_mutations(
            removed,
            MutationBatch(
                change_summary="Remove missing",
                operations=[RemoveSequenceFlowOp(name="Missing Flow")],
            ),
        )


def test_apply_mutations_remove_missing_entities_raises(sample_spec):
    with pytest.raises(MutationError, match="missing_node"):
        apply_mutations(
            sample_spec,
            MutationBatch(change_summary="x", operations=[RemoveNodeOp(node_id="missing_node")]),
        )

    with pytest.raises(MutationError, match="missing_table"):
        apply_mutations(
            sample_spec,
            MutationBatch(change_summary="x", operations=[RemoveTableOp(table_name="missing_table")]),
        )

    with pytest.raises(MutationError, match="Edge not found"):
        apply_mutations(
            sample_spec,
            MutationBatch(
                change_summary="x",
                operations=[RemoveEdgeOp(source="client", target="postgres_db")],
            ),
        )

    with pytest.raises(MutationError, match="Endpoint not found"):
        apply_mutations(
            sample_spec,
            MutationBatch(
                change_summary="x",
                operations=[RemoveEndpointOp(method="DELETE", path="/nonexistent")],
            ),
        )


def test_apply_mutations_update_scale_clears_assumed_fields(sample_spec):
    batch = MutationBatch(
        change_summary="Increase traffic 10x and specify 7yr retention",
        operations=[
            UpdateScaleOp(
                avg_rps=15_000.0,
                peak_rps=60_000.0,
                retention_years=7,
            )
        ],
    )
    updated = apply_mutations(sample_spec, batch)
    assert updated.scale_metrics.avg_rps == 15_000.0
    assert updated.scale_metrics.peak_rps == 60_000.0
    assert updated.scale_metrics.retention_years == 7
    assert "retention_years" not in updated.scale_metrics.assumed_fields


def test_apply_mutations_table_endpoint_sequence_and_remove_edge(sample_spec):
    batch = MutationBatch(
        change_summary="Add click_events table, endpoint, sequence flow, and replace edge",
        operations=[
            UpsertTableOp(
                table=TableSpec(
                    name="users",
                    columns=[
                        ColumnSpec(name="id", data_type="uuid", primary_key=True),
                        ColumnSpec(name="email", data_type="varchar(320)", unique=True),
                    ],
                    foreign_keys=[],
                )
            ),
            UpsertTableOp(
                table=TableSpec(
                    name="click_events",
                    columns=[
                        ColumnSpec(name="id", data_type="bigint", primary_key=True),
                        ColumnSpec(name="short_code", data_type="varchar(16)", indexed=True),
                    ],
                    foreign_keys=[],
                )
            ),
            UpsertEndpointOp(
                endpoint=EndpointSpec(
                    method="GET",
                    path="/urls/{code}/stats",
                    summary="Get click analytics",
                    service_id="shortener_svc",
                    tables_touched=["click_events", "short_urls"],
                    operation_ids=["resolve_short_url", "view_url_stats", "list_user_urls"],
                )
            ),
            RemoveEndpointOp(method="GET", path="/urls/{code}"),
            UpsertSequenceFlowOp(
                flow=SequenceFlow(
                    name="Create Short URL",
                    description="Persist new short code",
                    steps=[
                        SequenceStep(from_id="client", to_id="gateway", message="POST /urls"),
                        SequenceStep(from_id="gateway", to_id="shortener_svc", message="Create"),
                    ],
                )
            ),
        ],
    )
    updated = apply_mutations(sample_spec, batch)
    validate_architecture_spec(updated)
    assert any(t.name == "click_events" for t in updated.erd.tables)
    assert any(e.path == "/urls/{code}/stats" for e in updated.api.endpoints)
    assert not any(e.path == "/urls/{code}" for e in updated.api.endpoints)
    assert any(f.name == "Create Short URL" for f in updated.lld.sequence_flows)
