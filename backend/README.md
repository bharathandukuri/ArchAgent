# ArchAgent Backend

FastAPI service powering structured architecture generation, iterative named-entity refinement, deterministic artifact compilation, and PostgreSQL persistence.

## Key Modules

- `app/schemas/` — `ArchitectureSpec`, dynamic enum schema builders (`dynamic.py`), and named mutations (`mutations.py`)
- `app/validators/` — Truncation (`done_reason`) and cross-artifact referential integrity checks
- `app/llm/` — Ollama `/api/chat` client and multi-step generation/refinement pipeline
- `app/compilers/` — Deterministic Mermaid (`flowchart`, `sequenceDiagram`, `erDiagram`), Postgres DDL, OpenAPI 3.1 YAML, and Markdown compilers
- `app/db/` — Async SQLAlchemy models (`projects`, `spec_versions`) and repository
- `app/api/routes.py` — REST + SSE endpoints (`/api/health`, `/api/projects`, `/api/projects/generate`, `/api/projects/generate/stream`, `/api/projects/{id}/refine`, `/api/mermaid/repair`)

## Tasks

Run via root (`task backend:<name>`) or inside `backend/`:

```bash
task install      # uv sync
task dev          # Start FastAPI on 127.0.0.1:8000 with --reload
task test         # Run pytest
task cov          # Run pytest with coverage report
```
