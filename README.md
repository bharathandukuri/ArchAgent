# ArchAgent Studio

Software architecture generator that turns natural-language requirements and scale targets into High-Level Design (HLD), Low-Level Design (Sequence Flows), PostgreSQL ERD & DDL, OpenAPI 3.1 specs, and an interactive Markdown Architecture Design Document using local Ollama models.

## Architecture & Flow

- **Single Source of Truth (`ArchitectureSpec`):** Local Ollama (`stream: true`) produces a strict Pydantic JSON spec across small, grammar-constrained stages (`scope` → `operations` → `hld` → `erd` → `lld` → `api` → `narrative`), with dynamic JSON-schema `enum` constraints preventing cross-diagram hallucinations.
- **Data-Driven Sizing & Simple-First Scaling:** Users do not need to provide scale numbers. An `operations` stage identifies actors, core read/write operations, and an app-specific `proposed_dau`, while Python computes RPS, read/write ratios, and storage growth. Every value is tagged `given`, `assumed`, or `calculated`. Every cache, queue, or worker must state the numeric metric that justifies it, and **Plan for scale** (`10x`, `100x`, custom DAU) explains bottlenecks and added infrastructure.
- **Live SSE Streaming Logs:** Generation (`/api/projects/generate/stream`), regeneration (`/api/projects/{id}/regenerate/stream`), scale planning (`/api/projects/{id}/plan-scale/stream`), and refinement (`/api/projects/{id}/refine/stream`) stream structured events (`stage_start`, batched `token`s, `validation_error`, `retry`, `stage_done`, `complete`, `error`). In the workspace, logs collapse into a single progress line and expand on demand.
- **Deterministic Compilers:** HLD (with diff highlighting for proposals), Sequence/ERD Mermaid diagrams, quoted PostgreSQL DDL (tables first, composite PKs, deferred `ALTER TABLE` foreign keys), OpenAPI 3.1 YAML (with path parameters), and the Markdown ADR are compiled on the fly from `arch_spec`.
- **Unified Project Workspace & Safe Modification:**
  - `/` — Projects gallery with search, duplicate-project multi-select merge (one atomic transaction preserving parent history), rename/delete confirmation, and 3 example prompts when empty.
  - `/new` — Prompt intake (preserved on error), duplicate-project prompt ("Add as a new version of X" vs "Create a separate project"), collapsible scale overrides, and live stream logs.
  - `/projects/:id?tab=<tab>&v=<n>` — Unified workspace with center tabs (`HLD`, `Flows`, `Data`, `API`, `Assumptions`, `Doc`), always-visible AI assistant panel (mobile bottom sheet), quick actions (`Add caching`, `Plan for 10x`, `Plan for 100x`, `Regenerate`), **proposals** with visual diffs (`Accept` / `Discard`), click-to-edit **direct edits** (nodes, tables, endpoints, assumptions — zero LLM cost, server-validated), and a **version timeline** supporting version comparison (`/diff`) and non-destructive restore (`/restore`).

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
