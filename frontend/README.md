# ArchAgent Frontend

Vite + React Router + TypeScript Studio UI using shadcn/ui (Base UI) and `bharath-ui` components (`MermaidRenderer`, `MarkdownPreview`, `MarkdownToolbar`).

## Routes & Features

- `/` — Responsive project cards, search, multi-select merge confirmation, rename/delete dialogs, and empty-state example prompts
- `/new` — Requirements intake (preserved on errors), similar-project match dialog, collapsed scale overrides, and live `StreamLogPanel` with Cancel
- `/projects/:id?tab=<tab>&v=<n>` — Unified workspace (`HLD`, `Flows`, `Data`, `API`, `Assumptions`, `Doc`) with always-visible assistant sidebar (mobile bottom sheet), Pending Proposals (diff highlights + Accept/Discard), click-to-edit Direct Edits (components, tables, endpoints, assumptions), Version Timeline (compare + restore), and compact expandable stream logs
- System-synced light/dark theme persistence (`localStorage`), diagram zoom/fit/SVG export, and toast notifications

## Tasks

Run via root (`task frontend:<name>`) or inside `frontend/`:

```bash
task install      # npm install
task dev          # Start Vite dev server on port 5173 (proxies /api to FastAPI)
task test         # Run Vitest suite
task build        # Type-check (tsc -b) and build production bundle
task lint         # Run oxlint
```
