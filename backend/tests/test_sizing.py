import pytest

from app.schemas.sizing import build_initial_scale_metrics, recalculate_spec_assumptions
from app.schemas.spec import OperationsSpec, OperationSpec, ScaleMetrics, UserGivenScale


def _ops() -> list[OperationSpec]:
    return [
        OperationSpec(id="op1", name="Read A", actor="User", kind="read", calls_per_user_per_day=10, payload_kb=2),
        OperationSpec(id="op2", name="Read B", actor="User", kind="read", calls_per_user_per_day=10, payload_kb=4),
        OperationSpec(id="op3", name="Write A", actor="User", kind="write", calls_per_user_per_day=2, payload_kb=1),
        OperationSpec(id="op4", name="Write B", actor="Admin", kind="write", calls_per_user_per_day=3, payload_kb=3),
        OperationSpec(id="op5", name="Read C", actor="Admin", kind="read", calls_per_user_per_day=5, payload_kb=2),
    ]


def test_scale_metrics_has_no_silent_defaults():
    with pytest.raises(Exception):
        ScaleMetrics()  # type: ignore[call-arg]


def test_compute_scale_marks_assumed_and_calculated_and_user_wins():
    ops_spec = OperationsSpec(
        actors=["User", "Admin"],
        proposed_dau=5_000,
        proposed_dau_reason="Mid-size campus deployment",
        proposed_retention_years=3,
        proposed_p99_latency_ms=200,
        proposed_availability_sla="99.9%",
        operations=_ops(),
    )

    # Case 1: User gave no numbers
    scale1 = build_initial_scale_metrics(UserGivenScale(), ops_spec)
    assert scale1.dau == 5_000
    assert scale1.dau_reason == "Mid-size campus deployment"
    assert scale1.provenance["dau"] == "assumed"
    assert scale1.provenance["avg_rps"] == "calculated"
    assert scale1.provenance["peak_rps"] == "calculated"
    assert scale1.provenance["read_write_ratio"] == "calculated"
    assert scale1.provenance["daily_storage_gb"] == "calculated"
    # 5000 * 30 calls/day = 150,000 / 86400 = 1.74 RPS
    assert scale1.avg_rps == round(150_000 / 86_400, 2)
    assert scale1.peak_rps == round(scale1.avg_rps * 4.0, 2)
    # 25 reads vs 5 writes -> 5.0:1
    assert scale1.read_write_ratio == "5.0:1"

    # Case 2: User numbers always win and are marked 'given'
    scale2 = build_initial_scale_metrics(
        UserGivenScale(dau=50_000, avg_rps=999.0, retention_years=7),
        ops_spec,
    )
    assert scale2.dau == 50_000
    assert scale2.provenance["dau"] == "given"
    assert scale2.avg_rps == 999.0
    assert scale2.provenance["avg_rps"] == "given"
    assert scale2.retention_years == 7
    assert scale2.provenance["retention_years"] == "given"
    assert "dau" not in scale2.assumed_fields
    assert "retention_years" not in scale2.assumed_fields


def test_recalculate_spec_assumptions_updates_derived_numbers_without_llm(sample_spec):
    updated = recalculate_spec_assumptions(sample_spec, dau=2_000_000)
    assert updated.scale_metrics.dau == 2_000_000
    assert updated.scale_metrics.provenance["dau"] == "given"
    assert updated.scale_metrics.provenance["avg_rps"] == "calculated"
    # 2,000,000 * (1 + 100 + 2 + 3 + 0.2 = 106.2) / 86400
    expected_avg = round((2_000_000 * 106.2) / 86_400, 2)
    assert updated.scale_metrics.avg_rps == expected_avg
