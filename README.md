# ArchAgent Studio

Local-first software architecture generator that turns natural-language requirements into a validated `ArchitectureSpec` and compiles High-Level Design (HLD), Sequence Flows, PostgreSQL ERD & DDL, OpenAPI 3.1 YAML, a Markdown Architecture Design Document, and a downloadable project file bundle using local [Ollama](https://ollama.com) models.

![ArchAgent Studio walkthrough](./docs/demo.gif)

<details>
<summary>Static Workspace Screenshot (Overview, Metrics & Agent Trace)</summary>

![ArchAgent Studio workspace overview](./docs/workspace.png)

</details>

## Multi-Agent Pipeline

Instead of one monolithic prompt or a heavy agent framework, [`backend/app/agents/orchestrator.py`](./backend/app/agents/orchestrator.py) coordinates specialized Python agents over strict Pydantic schemas and dynamic JSON-schema `enum` constraints so components, tables, operations, and API paths cannot drift across artifacts:

| Agent | Stage | Responsibility |
|---|---|---|
| `RequirementsAnalystAgent` | `scope` | Extracts goals, actors, constraints, user-given numbers (`concurrency`, `dau`, SLAs), and workload needs (`untrusted_code`, `long_jobs`, `realtime`, `file_storage`). |
| `CapacityPlannerAgent` | `operations` | Lists core domain operations, actor DAU shares, and payload sizes; Python computes average/peak RPS, read/write ratio, and daily storage growth with `given` / `assumed` / `calculated` provenance. |
| `SystemArchitectAgent` | `hld` | Designs the simplest architecture meeting traffic and workload needs; requires numeric justification for caches, queues, and workers. |
| `DataModelerAgent` | `erd` | Produces normalized PostgreSQL tables, primary/composite keys, indexes, and foreign-key relationships backing every write operation. |
| `FlowDesignerAgent` | `lld` | Designs happy-path and critical failure-path sequence diagrams grounded in HLD node IDs. |
| `APIDesignerAgent` | `api` | Produces REST endpoints mapped to operations and tables with normalized base paths. |
| `NarrativeWriterAgent` | `narrative` | Writes architecture trade-offs and operational risks without placeholder text. |
| `ReviewerAgent` | `review` | Audits deterministic validation pass results across the whole spec and routes findings back to the responsible agent (up to 2 review rounds, cascading dependent agents when node or table names change). |
| `ChangeAgent` | `refine` | Plans targeted chat edits or scale upgrades (`10x`, `100x`, custom DAU) and runs only the affected agents as a reviewable **proposal**. |

Each agent uses `OLLAMA_MODEL` by default (`qwen3:4b`) and can be overridden individually via `AGENT_MODELS`. Deterministic validators run before and after review rounds, and compiled artifacts are regenerated cleanly from `arch_spec`.

## Background Runs & Real-Time Streaming

Architecture generation, regeneration, refinement, and scale planning run asynchronously in PostgreSQL-backed background jobs (`agent_runs` and `agent_events` in [`backend/app/db/models.py`](./backend/app/db/models.py)) managed by [`backend/app/runs/manager.py`](./backend/app/runs/manager.py):

- **Survives Navigation & Refreshes:** Starting a run returns `202 Accepted` immediately (`POST /api/runs/generate` or `POST /api/projects/{id}/runs`). Leaving or reloading `/projects/:id` replays persisted `agent_events` and resumes the live SSE stream (`GET /api/runs/{id}/stream`).
- **Broadcast-First Streaming & Heartbeats:** Tokens batch every `~100 ms` and broadcast to active SSE subscribers before queued async DB persistence; while Ollama loads the model or evaluates prompts before sending headers, `OllamaClient` emits `~1s` `heartbeat` events (`"Loading model / reading prompt..."`) so the live Trace never looks frozen.
- **Cancel, Retry & Restart Recovery:** Users can cancel running jobs (`POST /api/runs/{id}/cancel`), retry failed/interrupted runs from the last saved checkpoint (`POST /api/runs/{id}/retry`), and unfinished runs after a backend restart are marked `interrupted` automatically.
- **Single Stream & Trace UI:** Initial generation streams in the main canvas using composable shadcn **Trace** rows (`AgentTraceRow`), `bharath-ui` Shiki-highlighted JSON blocks (`StreamingCodeBlock`), conditional `Reasoning` (only when the model emits thinking), and `requestAnimationFrame`-batched updates so diagrams do not re-render per token.

## Studio Workspace Features

- **`/` Projects Gallery:** Responsive project cards with live status & progress, search, status filter tabs (`All`, `Active`, `Ready`, `Failed / Interrupted`), multi-select project merge in a single transaction, rename/delete `AlertDialog` confirmations, and starter prompts when empty.
- **`/new` New Architecture:** Centered prompt composer with example chips, collapsed optional scale overrides, duplicate-project detection, and session draft preservation on errors.
- **`/projects/:id` Unified Workspace:** Resizable split layout (collapsible desktop assistant panel + mobile `Sheet`), `Ctrl/Cmd+K` Command Palette, header version picker & timeline compare/restore drawer, and tabbed artifacts (`Overview`, `Architecture`, `Flows`, `Data`, `API`, `Assumptions`, `Files`, `Doc`):
  - **Overview:** Architecture summary, metric badges (`given` / `assumed` / `calculated`), goals, trade-offs, and risks.
  - **Diagrams (`Architecture` & `Flows`):** `bharath-ui` `MermaidRenderer` with zoom/fit/SVG export, diff highlights, AI Mermaid syntax repair, and click-to-edit components.
  - **Data & API:** Interactive tables/endpoints plus `bharath-ui` Shiki-highlighted SQL DDL (deferred `ALTER TABLE` FKs, quoted identifiers) and OpenAPI 3.1 YAML with `.sql` / `.yaml` downloads.
  - **Assumptions & Direct Edits:** Edit DAU, operation rates, components, tables, or endpoints with instant server validation and zero LLM calls.
  - **Files:** Virtual read-only project file tree (`docs/`, `diagrams/`, `database/`, `api/`, `spec/`) with diff badges (`A` / `M`), removed-file tracking, syntax-highlighted `CodeBlock`, and one-click `.zip` export.
  - **Doc:** Markdown ADR preview & scratch editor (`bharath-ui` `MarkdownPreview` & `MarkdownToolbar`) with unsaved local-edit guard.

## Services

| Service | Path | Description |
|---|---|---|
| Backend | [`backend/`](./backend/README.md) | FastAPI API, multi-agent orchestrator, background `RunManager`, validators, and compilers |
| Frontend | [`frontend/`](./frontend/README.md) | Vite + React Router UI with shadcn Base UI components, `bharath-ui`, and Vitest |
| Database | [`database/`](./database/README.md) | PostgreSQL 16 Docker Compose setup & local DB tasks |

## Quick Start

Demo environment variables are embedded in `Taskfile.yml`, so no `.env` file is required for local development. Ensure [Ollama](https://ollama.com) is running locally with `qwen3:4b` pulled (`ollama pull qwen3:4b`).

```bash
devbox shell      # Enters environment with task, uv, python 3.12, node 24, psql
task setup        # Starts Postgres and installs backend + frontend dependencies
task dev          # Starts Postgres, FastAPI (:8000), and Vite (:5173)
```

Optional backend settings (via `.env` or environment): `OLLAMA_MODEL`, `OLLAMA_NUM_CTX` (default `16384`), `OLLAMA_TIMEOUT_SECONDS`, and `AGENT_MODELS` (JSON map of agent name to model).

## Common Commands

```bash
task --list         # Show all tasks across root, db, backend, and frontend
task test           # Run backend pytest + coverage, frontend vitest, and Vite build
task frontend:lint  # Run oxlint across the frontend
task db:clean       # Truncate demo projects and run history from Postgres
task stop           # Stop database containers
```
