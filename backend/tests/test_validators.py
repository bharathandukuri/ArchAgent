import copy

import pytest

from app.schemas.spec import (
    ArchitectureSpec,
    ColumnSpec,
    EndpointSpec,
    ForeignKeySpec,
    HLDEdge,
    HLDNode,
    SequenceFlow,
    SequenceStep,
    TableSpec,
)
from app.validators.spec_validator import (
    SpecValidationError,
    TruncatedResponseError,
    check_ollama_response,
    validate_architecture_spec,
)


def test_check_ollama_response_accepts_stop():
    data = check_ollama_response(
        {"done": True, "done_reason": "stop", "message": {"content": '{"ok": true}'}}
    )
    assert data == '{"ok": true}'


@pytest.mark.parametrize(
    "payload,exc_type",
    [
        ({"done": True, "done_reason": "length", "message": {"content": "{}"}}, TruncatedResponseError),
        ({"done": False, "done_reason": "stop", "message": {"content": "{}"}}, TruncatedResponseError),
        ({"done": True, "done_reason": "stop", "message": {"content": ""}}, SpecValidationError),
        ({"done": True, "done_reason": "stop", "message": {}}, SpecValidationError),
    ],
)
def test_check_ollama_response_rejects_truncated_or_empty(payload, exc_type):
    with pytest.raises(exc_type):
        check_ollama_response(payload)


def test_validate_architecture_spec_accepts_valid_spec(sample_spec: ArchitectureSpec):
    validate_architecture_spec(sample_spec)


def test_validate_rejects_empty_lists(sample_spec: ArchitectureSpec):
    bad_nodes = copy.deepcopy(sample_spec)
    bad_nodes.hld.nodes = []
    with pytest.raises(SpecValidationError, match="nodes"):
        validate_architecture_spec(bad_nodes)

    bad_edges = copy.deepcopy(sample_spec)
    bad_edges.hld.edges = []
    with pytest.raises(SpecValidationError, match="edges"):
        validate_architecture_spec(bad_edges)

    bad_tables = copy.deepcopy(sample_spec)
    bad_tables.erd.tables = []
    with pytest.raises(SpecValidationError, match="tables"):
        validate_architecture_spec(bad_tables)

    bad_flows = copy.deepcopy(sample_spec)
    bad_flows.lld.sequence_flows = []
    with pytest.raises(SpecValidationError, match="sequence_flows"):
        validate_architecture_spec(bad_flows)

    bad_endpoints = copy.deepcopy(sample_spec)
    bad_endpoints.api.endpoints = []
    with pytest.raises(SpecValidationError, match="endpoints"):
        validate_architecture_spec(bad_endpoints)


def test_validate_rejects_orphan_hld_node(sample_spec: ArchitectureSpec):
    bad = copy.deepcopy(sample_spec)
    bad.hld.nodes.append(
        HLDNode(
            id="orphan_worker",
            label="Orphan",
            kind="service",
            technology="Python",
            layer="compute",
            responsibilities=["Nothing"],
        )
    )
    with pytest.raises(SpecValidationError, match="orphan"):
        validate_architecture_spec(bad)


def test_validate_rejects_missing_edge_reference(sample_spec: ArchitectureSpec):
    bad = copy.deepcopy(sample_spec)
    bad.hld.edges.append(
        HLDEdge(source="client", target="ghost_svc", protocol="HTTP", label="Call")
    )
    with pytest.raises(SpecValidationError, match="ghost_svc"):
        validate_architecture_spec(bad)


def test_validate_rejects_duplicate_node_and_table_names(sample_spec: ArchitectureSpec):
    bad_node = copy.deepcopy(sample_spec)
    bad_node.hld.nodes.append(copy.deepcopy(bad_node.hld.nodes[0]))
    with pytest.raises(SpecValidationError, match="duplicate"):
        validate_architecture_spec(bad_node)

    bad_table = copy.deepcopy(sample_spec)
    bad_table.erd.tables.append(copy.deepcopy(bad_table.erd.tables[0]))
    with pytest.raises(SpecValidationError, match="duplicate"):
        validate_architecture_spec(bad_table)


def test_validate_rejects_node_and_table_caps(sample_spec: ArchitectureSpec):
    too_many_nodes = copy.deepcopy(sample_spec)
    for i in range(25):
        nid = f"extra_{i}"
        too_many_nodes.hld.nodes.append(
            HLDNode(
                id=nid,
                label=nid,
                kind="service",
                technology="Go",
                layer="compute",
                responsibilities=["work"],
            )
        )
        too_many_nodes.hld.edges.append(
            HLDEdge(source="gateway", target=nid, protocol="gRPC", label="call")
        )
    with pytest.raises(SpecValidationError, match="25"):
        validate_architecture_spec(too_many_nodes)

    too_many_tables = copy.deepcopy(sample_spec)
    for i in range(15):
        too_many_tables.erd.tables.append(
            TableSpec(
                name=f"t_{i}",
                columns=[ColumnSpec(name="id", data_type="bigint", primary_key=True)],
                foreign_keys=[],
            )
        )
    with pytest.raises(SpecValidationError, match="15"):
        validate_architecture_spec(too_many_tables)


def test_validate_rejects_invalid_foreign_keys_and_missing_pk(sample_spec: ArchitectureSpec):
    bad_fk_table = copy.deepcopy(sample_spec)
    bad_fk_table.erd.tables[1].foreign_keys.append(
        ForeignKeySpec(column="user_id", references_table="missing_tbl", references_column="id")
    )
    with pytest.raises(SpecValidationError, match="missing_tbl"):
        validate_architecture_spec(bad_fk_table)

    bad_fk_col = copy.deepcopy(sample_spec)
    bad_fk_col.erd.tables[1].foreign_keys.append(
        ForeignKeySpec(column="user_id", references_table="users", references_column="nonexistent")
    )
    with pytest.raises(SpecValidationError, match="nonexistent"):
        validate_architecture_spec(bad_fk_col)

    no_pk = copy.deepcopy(sample_spec)
    no_pk.erd.tables[0].columns = [ColumnSpec(name="email", data_type="text", primary_key=False)]
    with pytest.raises(SpecValidationError, match="primary key"):
        validate_architecture_spec(no_pk)


def test_validate_rejects_dangling_sequence_and_api_references(sample_spec: ArchitectureSpec):
    bad_seq = copy.deepcopy(sample_spec)
    bad_seq.lld.sequence_flows = [
        SequenceFlow(
            name="Broken",
            description="Bad step",
            steps=[SequenceStep(from_id="client", to_id="invented_svc", message="hi")],
        )
    ]
    with pytest.raises(SpecValidationError, match="invented_svc"):
        validate_architecture_spec(bad_seq)

    bad_api_svc = copy.deepcopy(sample_spec)
    bad_api_svc.api.endpoints = [
        EndpointSpec(
            method="GET",
            path="/x",
            summary="x",
            service_id="unknown_svc",
            tables_touched=["users"],
        )
    ]
    with pytest.raises(SpecValidationError, match="unknown_svc"):
        validate_architecture_spec(bad_api_svc)

    bad_api_tbl = copy.deepcopy(sample_spec)
    bad_api_tbl.api.endpoints[0].tables_touched.append("ghost_table")
    with pytest.raises(SpecValidationError, match="ghost_table"):
        validate_architecture_spec(bad_api_tbl)

    unmapped_ops = copy.deepcopy(sample_spec)
    unmapped_ops.api.endpoints[1].operation_ids = ["resolve_short_url"]
    with pytest.raises(SpecValidationError, match="unmapped operations"):
        validate_architecture_spec(unmapped_ops)


def test_validate_rejects_excess_sequence_flows_empty_steps_and_bad_fk_source_col(sample_spec):
    too_many_flows = copy.deepcopy(sample_spec)
    for i in range(3):
        too_many_flows.lld.sequence_flows.append(
            SequenceFlow(
                name=f"Flow {i}",
                description="desc",
                steps=[SequenceStep(from_id="client", to_id="gateway", message="ping")],
            )
        )
    with pytest.raises(SpecValidationError, match="3"):
        validate_architecture_spec(too_many_flows)

    empty_steps = copy.deepcopy(sample_spec)
    empty_steps.lld.sequence_flows[0].steps = []
    with pytest.raises(SpecValidationError, match="no steps"):
        validate_architecture_spec(empty_steps)

    bad_fk_src = copy.deepcopy(sample_spec)
    bad_fk_src.erd.tables[1].foreign_keys.append(
        ForeignKeySpec(column="nonexistent_col", references_table="users", references_column="id")
    )
    with pytest.raises(SpecValidationError, match="nonexistent_col"):
        validate_architecture_spec(bad_fk_src)

    no_cols = copy.deepcopy(sample_spec)
    no_cols.erd.tables[0].columns = []
    with pytest.raises(SpecValidationError, match="no columns"):
        validate_architecture_spec(no_cols)


def test_validate_rejects_cache_queue_replica_without_numeric_justification(sample_spec):
    no_just = copy.deepcopy(sample_spec)
    redis = next(n for n in no_just.hld.nodes if n.id == "redis_cache")
    redis.justification = "Makes reads faster"
    with pytest.raises(SpecValidationError, match="number justifies"):
        validate_architecture_spec(no_just)

    replica = copy.deepcopy(sample_spec)
    replica.hld.nodes.append(
        HLDNode(
            id="postgres_replica",
            label="Postgres Read Replica",
            kind="database",
            technology="PostgreSQL 16",
            layer="data",
            responsibilities=["Serve reads"],
            justification="",
        )
    )
    replica.hld.edges.append(
        HLDEdge(source="shortener_svc", target="postgres_replica", protocol="TCP", label="Read")
    )
    with pytest.raises(SpecValidationError, match="number justifies"):
        validate_architecture_spec(replica)
