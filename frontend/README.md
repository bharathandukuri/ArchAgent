# ArchAgent Frontend

Vite + React + TypeScript Studio UI using shadcn/ui and `bharath-ui` components (`MermaidRenderer`, `MarkdownPreview`, `MarkdownToolbar`).

## Features

- Requirements intake with preset prompts and optional quantitative scale overrides
- Live SSE generation progress and versioned refinement / Q&A chat
- Interactive tabs for **Design Doc** (Preview / Edit / Split), **HLD**, **Sequence (LLD)**, **Database (ERD & SQL)**, and **API Spec**
- One-click AI Mermaid syntax repair and `.md` / `.sql` / `openapi.yaml` downloads

## Tasks

Run via root (`task frontend:<name>`) or inside `frontend/`:

```bash
task install      # npm install
task dev          # Start Vite dev server on port 5173 (proxies /api to FastAPI)
task test         # Run Vitest suite
task build        # Type-check (tsc -b) and build production bundle
task lint         # Run oxlint
```
