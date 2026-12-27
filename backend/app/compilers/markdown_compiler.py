from app.schemas.spec import ArchitectureSpec, CompiledArtifacts, ScaleMetrics


def _parse_rw_ratio(ratio_str: str) -> tuple[float, float]:
    try:
        parts = ratio_str.split(":")
        r = max(float(parts[0]), 0.1)
        w = max(float(parts[1]), 0.1)
        total = r + w
        return r / total, w / total
    except (ValueError, IndexError):
        return 0.9, 0.1


def _prov_tag(scale: ScaleMetrics, field: str) -> str:
    tag = scale.provenance.get(field)
    if tag:
        return f" ({tag})"
    if field in scale.assumed_fields:
        return " (assumed)"
    return ""


def _capacity_section(scale: ScaleMetrics) -> str:
    read_frac, write_frac = _parse_rw_ratio(scale.read_write_ratio)
    write_rps = scale.avg_rps * write_frac
    read_rps = scale.avg_rps * read_frac
    daily_write_gb = (
        scale.daily_storage_gb
        if scale.daily_storage_gb > 0
        else (write_rps * scale.avg_payload_kb * 86_400) / (1024 * 1024)
    )
    retention_days = scale.retention_years * 365
    total_storage_tb = (daily_write_gb * retention_days) / 1024
    replicated_tb = total_storage_tb * 3

    return "\n".join(
        [
            "## Capacity & Sizing Estimates",
            "",
            "| Metric | Value | Source |",
            "|---|---|---|",
            f"| DAU | {scale.dau:,} | {scale.provenance.get('dau', 'assumed')} |",
            f"| Average / Peak RPS | {scale.avg_rps:,.2f} / {scale.peak_rps:,.2f} req/s | {scale.provenance.get('avg_rps', 'calculated')} |",
            f"| Read / Write Split | {scale.read_write_ratio} ({read_rps:,.2f} R / {write_rps:,.2f} W req/s) | {scale.provenance.get('read_write_ratio', 'calculated')} |",
            f"| Avg Payload / Retention | {scale.avg_payload_kb} KB / {scale.retention_years} years | {scale.provenance.get('retention_years', 'assumed')} |",
            f"| Daily Growth | {daily_write_gb:,.4f} GB/day | {scale.provenance.get('daily_storage_gb', 'calculated')} |",
            f"| Latency / Availability SLO | p99 < {scale.p99_latency_ms} ms / {scale.availability_sla} | {scale.provenance.get('p99_latency_ms', 'assumed')} |",
            "",
            "$$",
            f"\\text{{Daily Write Volume}} = {write_rps:,.2f}\\,\\text{{req/s}} \\times {scale.avg_payload_kb}\\,\\text{{KB}} \\times 86{{,}}400\\,\\text{{s}} \\approx {daily_write_gb:,.4f}\\,\\text{{GB/day}}",
            "$$",
            "",
            "$$",
            f"\\text{{Storage ({scale.retention_years} yrs, 3x replication)}} = {daily_write_gb:,.4f} \\times {retention_days} \\times 3 \\approx {replicated_tb:,.2f}\\,\\text{{TB}}",
            "$$",
        ]
    )


def compile_markdown_doc(spec: ArchitectureSpec, artifacts: CompiledArtifacts) -> str:
    """Compile ArchitectureSpec and its diagrams into a complete Markdown ADR document."""
    sections: list[str] = [
        f"# {spec.title}",
        "",
        spec.summary,
        "",
    ]

    if spec.scale_metrics.assumed_fields:
        assumed = ", ".join(f"`{f}`" for f in spec.scale_metrics.assumed_fields)
        reason_note = (
            f" ({spec.scale_metrics.dau_reason})" if spec.scale_metrics.dau_reason else ""
        )
        sections.extend(
            [
                "> [!WARNING] Assumed Scale Parameters",
                f"> The following parameters were not provided in your prompt and were estimated for this application{reason_note}: {assumed}. Adjust them anytime in the Assumptions tab.",
                "",
            ]
        )

    sections.extend([_capacity_section(spec.scale_metrics), ""])

    if spec.operations:
        sections.extend(
            [
                "## Core Operations",
                "",
                "| Operation | Actor | Kind | Calls / User / Day | Payload (KB) |",
                "|---|---|---|---|---|",
            ]
        )
        for op in spec.operations:
            sections.append(
                f"| `{op.id}` ({op.name}) | {op.actor} | {op.kind} | {op.calls_per_user_per_day} | {op.payload_kb} |"
            )
        sections.append("")

    sections.extend(
        [
            "## High-Level Architecture (HLD)",
            "",
            "```mermaid",
            artifacts.hld_mermaid,
            "```",
            "",
        ]
    )

    justified_nodes = [n for n in spec.hld.nodes if n.justification]
    if justified_nodes:
        sections.extend(["### Component Sizing Justifications", ""])
        for n in justified_nodes:
            sections.append(f"- **`{n.id}` ({n.label})**: {n.justification}")
        sections.append("")

    sections.extend(["## Component Interactions (LLD)", ""])
    for seq in artifacts.sequence_diagrams:
        sections.extend(
            [
                f"### {seq.name}",
                "",
                seq.description,
                "",
                "```mermaid",
                seq.code,
                "```",
                "",
            ]
        )

    sections.extend(
        [
            "## Database Schema (ERD)",
            "",
            "```mermaid",
            artifacts.erd_mermaid,
            "```",
            "",
            "### PostgreSQL DDL",
            "",
            "```sql",
            artifacts.sql_ddl,
            "```",
            "",
        ]
    )

    sections.extend(
        [
            "## API Specification",
            "",
            "| Method | Path | Service | Operations | Auth | Tables |",
            "|---|---|---|---|---|---|",
        ]
    )
    for ep in spec.api.endpoints:
        tables = ", ".join(f"`{t}`" for t in ep.tables_touched) or "—"
        ops = ", ".join(f"`{o}`" for o in ep.operation_ids) or "—"
        sections.append(
            f"| `{ep.method}` | `{spec.api.base_path.rstrip('/')}{ep.path}` | `{ep.service_id}` | {ops} | {'Yes' if ep.auth_required else 'No'} | {tables} |"
        )
    sections.append("")

    if spec.tradeoffs:
        sections.extend(["> [!NOTE] Key Architectural Trade-offs"])
        for item in spec.tradeoffs:
            sections.append(f"> - {item}")
        sections.append("")

    if spec.risks:
        sections.extend(["> [!CAUTION] Risks & Failure Modes"])
        for item in spec.risks:
            sections.append(f"> - {item}")
        sections.append("")

    return "\n".join(sections)
