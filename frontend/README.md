# ArchAgent Frontend

Vite + React Router + TypeScript Studio UI using shadcn/ui (Base UI) and `bharath-ui` components (`MermaidRenderer`, `MarkdownPreview`, `MarkdownToolbar`).

## Routes & Features

- `/` — Responsive project cards, search, rename/delete dialogs, and empty-state example prompts
- `/new` — Requirements intake (preserved on errors), collapsed scale overrides, and live `StreamLogPanel` with Cancel
- `/projects/:id` — Overview with assumed scale badges and navigation cards
- `/projects/:id/:option?v=<n>` — Full-width views for `design-doc` (with unsaved-edit warning), `hld`, `sequence`, `database`, `api-spec`, `refine`, and `versions`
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
