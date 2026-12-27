from app.schemas.spec import (
    ArchitectureSpec,
    OperationsSpec,
    OperationSpec,
    ProvenanceKind,
    ScaleMetrics,
    UserGivenScale,
)


def _format_rw_ratio(reads_per_day: float, writes_per_day: float) -> str:
    if writes_per_day <= 0:
        return "100:0"
    if reads_per_day <= 0:
        return "0:100"
    if reads_per_day >= writes_per_day:
        ratio = reads_per_day / writes_per_day
        return f"{int(round(ratio)) if ratio >= 10 else round(ratio, 1)}:1"
    ratio = writes_per_day / reads_per_day
    return f"1:{int(round(ratio)) if ratio >= 10 else round(ratio, 1)}"


def compute_scale_from_operations(
    *,
    dau: int,
    dau_reason: str,
    dau_provenance: ProvenanceKind,
    operations: list[OperationSpec],
    retention_years: int,
    retention_provenance: ProvenanceKind,
    p99_latency_ms: int,
    p99_provenance: ProvenanceKind,
    availability_sla: str,
    sla_provenance: ProvenanceKind,
    actor_shares: dict[str, float] | None = None,
    concurrent_users: int | None = None,
    concurrent_provenance: ProvenanceKind = "assumed",
    user_scale: UserGivenScale | None = None,
    peak_multiplier: float = 4.0,
) -> ScaleMetrics:
    """Compute RPS, read/write ratio, payload, and storage deterministically per actor share."""
    if not operations:
        raise ValueError("operations list must be non-empty to compute scale metrics")

    shares = actor_shares or {}

    def _effective_users(op: OperationSpec) -> float:
        share = shares.get(op.actor, 1.0)
        return max(dau * share, 0.0)

    reads_per_day = sum(
        op.calls_per_user_per_day * _effective_users(op)
        for op in operations
        if op.kind == "read"
    )
    writes_per_day = sum(
        op.calls_per_user_per_day * _effective_users(op)
        for op in operations
        if op.kind == "write"
    )
    total_calls_per_day = reads_per_day + writes_per_day
    total_weighted_payload = sum(
        op.calls_per_user_per_day * _effective_users(op) * op.payload_kb
        for op in operations
    )
    daily_write_kb = sum(
        op.calls_per_user_per_day * _effective_users(op) * op.payload_kb
        for op in operations
        if op.kind == "write"
    )

    calc_avg_rps = max(round(total_calls_per_day / 86_400.0, 2), 0.01)
    calc_peak_rps = max(round(calc_avg_rps * peak_multiplier, 2), 0.01)

    # When concurrent_users is known, peak RPS must at least accommodate concurrent active sessions
    effective_concurrency = concurrent_users
    if user_scale and user_scale.concurrent_users is not None:
        effective_concurrency = user_scale.concurrent_users
        concurrent_provenance = "given"

    if effective_concurrency is not None and effective_concurrency > 0:
        concurrency_peak_floor = round(effective_concurrency * 0.5, 2)
        calc_peak_rps = max(calc_peak_rps, concurrency_peak_floor)

    calc_rw_ratio = _format_rw_ratio(reads_per_day, writes_per_day)
    calc_avg_payload_kb = round(
        total_weighted_payload / total_calls_per_day if total_calls_per_day > 0 else 1.0,
        2,
    )
    daily_storage_gb = round(daily_write_kb / (1024.0 * 1024.0), 4)

    provenance: dict[str, ProvenanceKind] = {
        "dau": dau_provenance,
        "retention_years": retention_provenance,
        "p99_latency_ms": p99_provenance,
        "availability_sla": sla_provenance,
        "avg_rps": "calculated",
        "peak_rps": "calculated",
        "read_write_ratio": "calculated",
        "avg_payload_kb": "calculated",
        "daily_storage_gb": "calculated",
    }
    if effective_concurrency is not None:
        provenance["concurrent_users"] = concurrent_provenance

    avg_rps = calc_avg_rps
    if user_scale and user_scale.avg_rps is not None:
        avg_rps = user_scale.avg_rps
        provenance["avg_rps"] = "given"

    peak_rps = calc_peak_rps
    if user_scale and user_scale.peak_rps is not None:
        peak_rps = user_scale.peak_rps
        provenance["peak_rps"] = "given"

    read_write_ratio = calc_rw_ratio
    if user_scale and user_scale.read_write_ratio is not None:
        read_write_ratio = user_scale.read_write_ratio
        provenance["read_write_ratio"] = "given"

    avg_payload_kb = calc_avg_payload_kb
    if user_scale and user_scale.avg_payload_kb is not None:
        avg_payload_kb = user_scale.avg_payload_kb
        provenance["avg_payload_kb"] = "given"

    assumed_fields = sorted(k for k, v in provenance.items() if v == "assumed")
    return ScaleMetrics(
        dau=dau,
        concurrent_users=effective_concurrency,
        dau_reason=dau_reason,
        avg_rps=avg_rps,
        peak_rps=peak_rps,
        peak_multiplier=peak_multiplier,
        read_write_ratio=read_write_ratio,
        avg_payload_kb=avg_payload_kb,
        daily_storage_gb=daily_storage_gb,
        retention_years=retention_years,
        p99_latency_ms=p99_latency_ms,
        availability_sla=availability_sla,
        provenance=provenance,
        assumed_fields=assumed_fields,
    )


def build_initial_scale_metrics(
    user_scale: UserGivenScale,
    ops_spec: OperationsSpec,
) -> ScaleMetrics:
    """Resolve user-given numbers vs app-specific assumptions and compute derived numbers."""
    concurrent_users = user_scale.concurrent_users
    concurrent_prov: ProvenanceKind = "given" if concurrent_users is not None else "assumed"

    if user_scale.dau is not None:
        dau = user_scale.dau
        dau_prov: ProvenanceKind = "given"
        dau_reason = "Provided in requirements"
    else:
        dau = ops_spec.proposed_dau
        if concurrent_users is not None and dau < concurrent_users:
            dau = concurrent_users * 4
        dau_prov = "assumed"
        dau_reason = ops_spec.proposed_dau_reason

    if user_scale.retention_years is not None:
        retention = user_scale.retention_years
        ret_prov: ProvenanceKind = "given"
    else:
        retention = ops_spec.proposed_retention_years
        ret_prov = "assumed"

    if user_scale.p99_latency_ms is not None:
        p99 = user_scale.p99_latency_ms
        p99_prov: ProvenanceKind = "given"
    else:
        p99 = ops_spec.proposed_p99_latency_ms
        p99_prov = "assumed"

    if user_scale.availability_sla is not None:
        sla = user_scale.availability_sla
        sla_prov: ProvenanceKind = "given"
    else:
        sla = ops_spec.proposed_availability_sla
        sla_prov = "assumed"

    return compute_scale_from_operations(
        dau=dau,
        dau_reason=dau_reason,
        dau_provenance=dau_prov,
        operations=ops_spec.operations,
        actor_shares=ops_spec.actor_shares,
        concurrent_users=concurrent_users,
        concurrent_provenance=concurrent_prov,
        retention_years=retention,
        retention_provenance=ret_prov,
        p99_latency_ms=p99,
        p99_provenance=p99_prov,
        availability_sla=sla,
        sla_provenance=sla_prov,
        user_scale=user_scale,
    )


def extract_user_given_scale(scale: ScaleMetrics) -> UserGivenScale:
    """Reconstruct UserGivenScale from provenance entries marked 'given'."""
    prov = scale.provenance or {}
    return UserGivenScale(
        dau=scale.dau if prov.get("dau") == "given" else None,
        concurrent_users=(
            scale.concurrent_users
            if prov.get("concurrent_users") == "given" and scale.concurrent_users is not None
            else None
        ),
        avg_rps=scale.avg_rps if prov.get("avg_rps") == "given" else None,
        peak_rps=scale.peak_rps if prov.get("peak_rps") == "given" else None,
        read_write_ratio=(
            scale.read_write_ratio if prov.get("read_write_ratio") == "given" else None
        ),
        avg_payload_kb=(
            scale.avg_payload_kb if prov.get("avg_payload_kb") == "given" else None
        ),
        retention_years=(
            scale.retention_years if prov.get("retention_years") == "given" else None
        ),
        p99_latency_ms=(
            scale.p99_latency_ms if prov.get("p99_latency_ms") == "given" else None
        ),
        availability_sla=(
            scale.availability_sla if prov.get("availability_sla") == "given" else None
        ),
    )


def recalculate_spec_assumptions(
    spec: ArchitectureSpec,
    *,
    dau: int | None = None,
    operations: list[OperationSpec] | None = None,
    retention_years: int | None = None,
    p99_latency_ms: int | None = None,
    availability_sla: str | None = None,
) -> ArchitectureSpec:
    """Recalculate derived scale metrics on an ArchitectureSpec without any LLM call."""
    updated = spec.model_copy(deep=True)
    prev = updated.scale_metrics
    next_ops = operations if operations is not None else updated.operations
    if operations is not None:
        updated.operations = operations

    next_dau = dau if dau is not None else prev.dau
    dau_prov: ProvenanceKind = "given" if dau is not None else prev.provenance.get("dau", "assumed")
    dau_reason = "Edited in Assumptions" if dau is not None else prev.dau_reason

    next_ret = retention_years if retention_years is not None else prev.retention_years
    ret_prov: ProvenanceKind = (
        "given" if retention_years is not None else prev.provenance.get("retention_years", "assumed")
    )

    next_p99 = p99_latency_ms if p99_latency_ms is not None else prev.p99_latency_ms
    p99_prov: ProvenanceKind = (
        "given" if p99_latency_ms is not None else prev.provenance.get("p99_latency_ms", "assumed")
    )

    next_sla = availability_sla if availability_sla is not None else prev.availability_sla
    sla_prov: ProvenanceKind = (
        "given" if availability_sla is not None else prev.provenance.get("availability_sla", "assumed")
    )

    if next_ops:
        updated.scale_metrics = compute_scale_from_operations(
            dau=next_dau,
            dau_reason=dau_reason,
            dau_provenance=dau_prov,
            operations=next_ops,
            actor_shares=updated.actor_shares,
            concurrent_users=prev.concurrent_users,
            concurrent_provenance=prev.provenance.get("concurrent_users", "assumed"),
            retention_years=next_ret,
            retention_provenance=ret_prov,
            p99_latency_ms=next_p99,
            p99_provenance=p99_prov,
            availability_sla=next_sla,
            sla_provenance=sla_prov,
            peak_multiplier=prev.peak_multiplier,
        )
    else:
        ratio = next_dau / max(prev.dau, 1)
        provenance = dict(prev.provenance)
        provenance["dau"] = dau_prov
        provenance["retention_years"] = ret_prov
        provenance["p99_latency_ms"] = p99_prov
        provenance["availability_sla"] = sla_prov
        updated.scale_metrics = ScaleMetrics(
            dau=next_dau,
            concurrent_users=prev.concurrent_users,
            dau_reason=dau_reason,
            avg_rps=round(prev.avg_rps * ratio, 2),
            peak_rps=round(prev.peak_rps * ratio, 2),
            peak_multiplier=prev.peak_multiplier,
            read_write_ratio=prev.read_write_ratio,
            avg_payload_kb=prev.avg_payload_kb,
            daily_storage_gb=round(prev.daily_storage_gb * ratio, 4),
            retention_years=next_ret,
            p99_latency_ms=next_p99,
            availability_sla=next_sla,
            provenance=provenance,
            assumed_fields=sorted(k for k, v in provenance.items() if v == "assumed"),
        )
    return updated
