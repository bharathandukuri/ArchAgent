from app.compilers.mermaid_sanitizer import (
    sanitize_erd_type,
    sanitize_mermaid_id,
    sanitize_mermaid_label,
)
from app.schemas.spec import ERDSpec


def compile_erd_mermaid(erd: ERDSpec) -> str:
    """Compile ERDSpec into a Mermaid erDiagram."""
    lines: list[str] = ["erDiagram"]

    fk_columns_by_table: dict[str, set[str]] = {
        t.name: {fk.column for fk in t.foreign_keys} for t in erd.tables
    }

    for table in erd.tables:
        safe_tbl = sanitize_mermaid_id(table.name)
        lines.append(f"  {safe_tbl} {{")
        fk_cols = fk_columns_by_table.get(table.name, set())
        for col in table.columns:
            dtype = sanitize_erd_type(col.data_type)
            col_name = sanitize_mermaid_id(col.name)
            constraints: list[str] = []
            if col.primary_key:
                constraints.append("PK")
            if col.name in fk_cols:
                constraints.append("FK")
            if col.unique and not col.primary_key:
                constraints.append("UK")
            suffix = f" {','.join(constraints)}" if constraints else ""
            lines.append(f"    {dtype} {col_name}{suffix}")
        lines.append("  }")

    for table in erd.tables:
        child_tbl = sanitize_mermaid_id(table.name)
        for fk in table.foreign_keys:
            parent_tbl = sanitize_mermaid_id(fk.references_table)
            label = sanitize_mermaid_label(fk.column)
            lines.append(f'  {parent_tbl} ||--o{{ {child_tbl} : "{label}"')

    return "\n".join(lines)
