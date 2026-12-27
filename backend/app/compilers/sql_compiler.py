from app.compilers.mermaid_sanitizer import sanitize_mermaid_id
from app.schemas.spec import ERDSpec


def compile_sql_ddl(erd: ERDSpec) -> str:
    """Compile ERDSpec into PostgreSQL DDL statements."""
    statements: list[str] = []
    index_statements: list[str] = []

    for table in erd.tables:
        tbl_name = sanitize_mermaid_id(table.name)
        fk_by_col = {fk.column: fk for fk in table.foreign_keys}
        col_lines: list[str] = []

        for col in table.columns:
            col_name = sanitize_mermaid_id(col.name)
            parts = [f"  {col_name} {col.data_type}"]
            if col.primary_key:
                parts.append("PRIMARY KEY")
            elif not col.nullable:
                parts.append("NOT NULL")
            if col.unique and not col.primary_key:
                parts.append("UNIQUE")
            if col.name in fk_by_col:
                fk = fk_by_col[col.name]
                ref_tbl = sanitize_mermaid_id(fk.references_table)
                ref_col = sanitize_mermaid_id(fk.references_column)
                parts.append(f"REFERENCES {ref_tbl}({ref_col})")
            col_lines.append(" ".join(parts))

            if col.indexed and not col.primary_key and not col.unique:
                idx_name = f"idx_{tbl_name}_{col_name}"
                index_statements.append(
                    f"CREATE INDEX IF NOT EXISTS {idx_name} ON {tbl_name}({col_name});"
                )

        body = ",\n".join(col_lines)
        statements.append(f"CREATE TABLE IF NOT EXISTS {tbl_name} (\n{body}\n);")

    if index_statements:
        statements.extend(index_statements)

    return "\n\n".join(statements)
