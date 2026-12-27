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


def _capacity_section(scale: ScaleMetrics) -> str:
    read_frac, write_frac = _parse_rw_ratio(scale.read_write_ratio)
    write_rps = scale.avg_rps * write_frac
    read_rps = scale.avg_rps * read_frac
    daily_write_gb = (write_rps * scale.avg_payload_kb * 86_400) / (1024 * 1024)
    retention_days = scale.retention_years * 365
    total_storage_tb = (daily_write_gb * retention_days) / 1024
    replicated_tb = total_storage_tb * 3

    return "\n".join(
        [
            "## Capacity & Sizing Estimates",
            "",
            "| Metric | Value |",
            "|---|---|",
            f"| DAU | {scale.dau:,} |",
            f"| Average / Peak RPS | {scale.avg_rps:,.1f} / {scale.peak_rps:,.1f} req/s |",
            f"| Read / Write Split | {scale.read_write_ratio} ({read_rps:,.1f} R / {write_rps:,.1f} W req/s) |",
            f"| Avg Payload / Retention | {scale.avg_payload_kb} KB / {scale.retention_years} years |",
            f"| Latency / Availability SLO | p99 < {scale.p99_latency_ms} ms / {scale.availability_sla} |",
            "",
            "$$",
            f"\\text{{Daily Write Volume}} = {write_rps:,.1f}\\,\\text{{req/s}} \\times {scale.avg_payload_kb}\\,\\text{{KB}} \\times 86{{,}}400\\,\\text{{s}} \\approx {daily_write_gb:,.2f}\\,\\text{{GB/day}}",
            "$$",
            "",
            "$$",
            f"\\text{{Storage ({scale.retention_years} yrs, 3x replication)}} = {daily_write_gb:,.2f} \\times {retention_days} \\times 3 \\approx {replicated_tb:,.2f}\\,\\text{{TB}}",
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
        sections.extend(
            [
                "> [!WARNING] Assumed Scale Parameters",
                f"> The following parameters were not provided in your prompt and use explicit defaults: {assumed}. Update them anytime via refinement.",
                "",
            ]
        )

    sections.extend([_capacity_section(spec.scale_metrics), ""])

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
            "| Method | Path | Service | Auth | Rate Limit (RPM) | Tables |",
            "|---|---|---|---|---|---|",
        ]
    )
    for ep in spec.api.endpoints:
        tables = ", ".join(f"`{t}`" for t in ep.tables_touched) or "—"
        rl = str(ep.rate_limit_rpm) if ep.rate_limit_rpm is not None else "—"
        sections.append(
            f"| `{ep.method}` | `{spec.api.base_path.rstrip('/')}{ep.path}` | `{ep.service_id}` | {'Yes' if ep.auth_required else 'No'} | {rl} | {tables} |"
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
