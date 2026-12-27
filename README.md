# ArchAgent Studio

Software architecture generator that turns natural-language requirements and scale targets into High-Level Design (HLD), Low-Level Design (Sequence Flows), PostgreSQL ERD & DDL, OpenAPI 3.1 specs, and an interactive Markdown Architecture Design Document using local Ollama models.

## Architecture & Flow

- **Single Source of Truth (`ArchitectureSpec`):** Local Ollama (`stream: true`) produces a strict Pydantic JSON spec across small, grammar-constrained stages (`scope` → `hld` → `erd` → `lld` → `api` → `narrative`), with dynamic JSON-schema `enum` constraints preventing cross-diagram hallucinations.
- **Live SSE Streaming Logs:** Generation (`/api/projects/generate/stream`) and refinement (`/api/projects/{id}/refine/stream`) stream structured events (`stage_start`, batched `token`s every ~100 ms, `validation_error`, `retry`, `stage_done` with duration & token counts, `complete`, `error`) into a collapsible session log panel with Cancel, Copy, and Clear controls. Client disconnects cancel in-flight background tasks cleanly.
- **Deterministic Compilers:** HLD/Sequence/ERD Mermaid diagrams, quoted PostgreSQL DDL (tables first, composite PKs, deferred `ALTER TABLE` foreign keys), OpenAPI 3.1 YAML (with declared path parameters), and the Markdown ADR (with KaTeX sizing math) are compiled on the fly from `arch_spec`.
- **Lean Postgres Storage:** Stores `projects` and `spec_versions` in PostgreSQL 16.
- **Multi-Page React Router UI:**
  - `/` — Projects gallery with search, rename/delete confirmation, and 3 example prompts when empty.
  - `/new` — Prompt intake (preserved on failure), collapsible scale overrides, and live stream log panel.
  - `/projects/:id` — Project overview with summary, scale numbers (marking assumed defaults), version selector (`?v=`), and option cards.
  - `/projects/:id/<option>?v=<n>` — Full-width views (`design-doc`, `hld`, `sequence`, `database`, `api-spec`, `refine`, `versions`) with breadcrumbs, zoom/fit/copy/SVG export, and browser-only unsaved edit warnings.

## Services

| Service | Path | Description |
|---|---|---|
| Backend | [`backend/`](./backend/README.md) | FastAPI API, Ollama streaming pipeline, validators, and compilers |
| Frontend | [`frontend/`](./frontend/README.md) | Vite React Router Studio UI with shadcn and `bharath-ui` |
| Database | [`database/`](./database/README.md) | PostgreSQL 16 Docker Compose setup & local DB tasks |

## Quick Start

Demo environment variables are embedded in the `Taskfile.yml` files, so no `.env` file is required for local development. Ensure [Ollama](https://ollama.com) is running locally with `qwen3:4b` pulled (`ollama pull qwen3:4b`).

```bash
devbox shell      # Enters environment with task, uv, python 3.12, node 24, psql
task setup        # Starts Postgres and installs backend + frontend dependencies
task dev          # Starts Postgres, FastAPI (:8000), and Vite (:5173)
```

## Common Commands

```bash
task --list       # Show all tasks across root, db, backend, and frontend
task test         # Run backend pytest + coverage, frontend vitest, and Vite build
task stop         # Stop database containers
```
