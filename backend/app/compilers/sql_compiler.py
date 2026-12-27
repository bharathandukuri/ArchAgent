from app.schemas.spec import ERDSpec


def _quote_ident(name: str) -> str:
    cleaned = name.strip().replace('"', '""')
    return f'"{cleaned}"'


def compile_sql_ddl(erd: ERDSpec) -> str:
    """Compile ERDSpec into PostgreSQL DDL statements with deferred foreign keys."""
    table_statements: list[str] = []
    index_statements: list[str] = []
    fk_statements: list[str] = []

    for table in erd.tables:
        raw_tbl = table.name.strip()
        tbl_ident = _quote_ident(raw_tbl)
        pk_cols = [col for col in table.columns if col.primary_key]
        is_composite_pk = len(pk_cols) > 1
        col_lines: list[str] = []

        for col in table.columns:
            raw_col = col.name.strip()
            col_ident = _quote_ident(raw_col)
            parts = [f"  {col_ident} {col.data_type}"]
            if col.primary_key and not is_composite_pk:
                parts.append("PRIMARY KEY")
            elif col.primary_key or not col.nullable:
                parts.append("NOT NULL")
            if col.unique and not col.primary_key:
                parts.append("UNIQUE")
            col_lines.append(" ".join(parts))

            if col.indexed and not (col.primary_key and not is_composite_pk) and not col.unique:
                idx_ident = _quote_ident(f"idx_{raw_tbl}_{raw_col}")
                index_statements.append(
                    f"CREATE INDEX IF NOT EXISTS {idx_ident} ON {tbl_ident} ({col_ident});"
                )

        if is_composite_pk:
            pk_list = ", ".join(_quote_ident(c.name.strip()) for c in pk_cols)
            col_lines.append(f"  PRIMARY KEY ({pk_list})")

        body = ",\n".join(col_lines)
        table_statements.append(f"CREATE TABLE IF NOT EXISTS {tbl_ident} (\n{body}\n);")

        for fk in table.foreign_keys:
            fk_name = _quote_ident(f"fk_{raw_tbl}_{fk.column.strip()}")
            col_ident = _quote_ident(fk.column.strip())
            ref_tbl_ident = _quote_ident(fk.references_table.strip())
            ref_col_ident = _quote_ident(fk.references_column.strip())
            fk_statements.append(
                f"ALTER TABLE {tbl_ident} ADD CONSTRAINT {fk_name} "
                f"FOREIGN KEY ({col_ident}) REFERENCES {ref_tbl_ident} ({ref_col_ident});"
            )

    all_statements = table_statements + index_statements + fk_statements
    return "\n\n".join(all_statements)
