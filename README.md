# ArchAgent Studio

Software architecture generator that turns natural-language requirements and scale targets into High-Level Design (HLD), Low-Level Design (Sequence Flows), PostgreSQL ERD & DDL, OpenAPI 3.1 specs, and an interactive Markdown Architecture Design Document using local Ollama models.

## Architecture

- **Single Source of Truth (`ArchitectureSpec`):** The local LLM produces a strict Pydantic JSON spec across small, grammar-constrained steps (`scope` → `hld` → `erd` → `lld` → `api` → `narrative`), with dynamic JSON-schema `enum` constraints preventing cross-diagram hallucinations.
- **Deterministic Compilers:** HLD/Sequence/ERD Mermaid diagrams, PostgreSQL DDL, OpenAPI 3.1 YAML, and the Markdown ADR (with KaTeX sizing math) are compiled on the fly from `arch_spec`.
- **Lean Postgres Storage:** Stores `projects` and `spec_versions` in PostgreSQL 16.
- **Interactive UI:** Vite + React + shadcn/ui + `bharath-ui` (`MermaidRenderer`, `MarkdownPreview`, `MarkdownToolbar`).

## Services

| Service | Path | Description |
|---|---|---|
| Backend | [`backend/`](./backend/README.md) | FastAPI API, Ollama pipeline, validators, and compilers |
| Frontend | [`frontend/`](./frontend/README.md) | Vite React Studio UI with Mermaid & Markdown tooling |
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
