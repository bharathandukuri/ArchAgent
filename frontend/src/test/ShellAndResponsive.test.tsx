import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createMemoryRouter, RouterProvider } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/components/mermaid-renderer", () => ({
  MermaidRenderer: ({ code, downloadName }: { code: string; downloadName?: string }) => (
    <div data-testid={`mermaid-${downloadName ?? "diagram"}`}>
      <pre>{code}</pre>
    </div>
  ),
}))

vi.mock("@/components/markdown-preview", () => ({
  MarkdownPreview: ({ content }: { content: string }) => (
    <div data-testid="markdown-preview">{content}</div>
  ),
  toggleTaskAtLine: (md: string) => md,
}))

import { routeConfig } from "@/App"
import { LiveRunMainView } from "@/components/ai/LiveRunMainView"
import { createRunStreamStore } from "@/hooks/useRunStreamStore"
import type { ProjectSummary, ProjectWorkspaceResponse } from "@/types/arch"

const PROJ: ProjectSummary = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "Ticket Booking System",
  slug: "ticket-booking-abc123",
  status: "ready",
  prompt_excerpt: "Seat reservation with locking",
  latest_version_num: 1,
  created_at: "2026-12-27T04:00:00Z",
  updated_at: "2026-12-27T04:00:00Z",
}

const WORKSPACE: ProjectWorkspaceResponse = {
  project: PROJ,
  version: {
    id: "22222222-2222-2222-2222-222222222222",
    project_id: PROJ.id,
    version_num: 1,
    parent_version_id: null,
    user_prompt: "Design a ticket booking system",
    scale_metrics: {
      dau: 50000,
      avg_rps: 25,
      peak_rps: 100,
      read_write_ratio: "10:1",
      avg_payload_kb: 2,
      retention_years: 3,
      p99_latency_ms: 100,
      availability_sla: "99.9%",
      assumed_fields: [],
    },
    arch_spec: {
      summary: "High-concurrency seat booking service.",
      scope: { goals: ["Zero double booking"] },
      tradeoffs: ["Use Redis distributed locks over pessimistic DB locks for hot events."],
      risks: ["Clock skew on lock TTL expiration."],
      hld: { nodes: [], edges: [] },
      erd: { tables: [] },
      api: { base_path: "/api/v1", endpoints: [] },
    },
    change_summary: "Initial architecture",
    created_at: "2026-12-27T04:00:00Z",
  },
  versions: [
    {
      id: "22222222-2222-2222-2222-222222222222",
      version_num: 1,
      change_summary: "Initial architecture",
      created_at: "2026-12-27T04:00:00Z",
    },
  ],
  artifacts: {
    hld_mermaid: "flowchart TD\n  client --> api",
    erd_mermaid: "erDiagram",
    sequence_diagrams: [],
    sql_ddl: "-- ddl",
    openapi_yaml: "openapi: 3.1.0",
    markdown_doc: "# Ticket Booking",
  },
}

describe("Shell, Command Palette, Responsive Workspace, and LiveRunMainView", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 1280 })
  })

  it("opens Command Palette via Ctrl+K and navigates to workspace Overview and collapses Assistant", async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url === "/api/health") {
          return new Response(
            JSON.stringify({ status: "ok", db: "ok", ollama: "ok", ollama_model: "qwen3:4b", available_models: ["qwen3:4b"] })
          )
        }
        if (url === "/api/projects") return new Response(JSON.stringify([PROJ]))
        if (url === `/api/projects/${PROJ.id}`) return new Response(JSON.stringify(WORKSPACE))
        throw new Error(`Unexpected fetch: ${url}`)
      })
    )

    const router = createMemoryRouter(routeConfig, { initialEntries: ["/"] })
    render(<RouterProvider router={router} />)

    await waitFor(() => {
      expect(screen.getAllByText("Ticket Booking System").length).toBeGreaterThan(0)
    })

    await user.keyboard("{Control>}k{/Control}")
    const cmdInput = await screen.findByPlaceholderText(/Type a command or search projects/i)
    await user.type(cmdInput, "Ticket")
    await user.click(await screen.findByRole("option", { name: /Ticket Booking System/i }))

    expect(await screen.findByText("High-concurrency seat booking service.")).toBeInTheDocument()
    expect(screen.getByText("Zero double booking")).toBeInTheDocument()

    // Collapse desktop Assistant panel via header button
    await user.click(screen.getByRole("button", { name: /Collapse assistant panel/i }))
    expect(screen.queryByText("Architecture Assistant")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Expand assistant panel/i })).toBeInTheDocument()
  })

  it("switches to mobile Sheet at 360px viewport and renders LiveRunMainView heartbeat + streaming", async () => {
    const user = userEvent.setup()
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 360 })

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url === "/api/health") {
          return new Response(
            JSON.stringify({ status: "ok", db: "ok", ollama: "ok", ollama_model: "qwen3:4b", available_models: ["qwen3:4b"] })
          )
        }
        if (url === "/api/projects") return new Response(JSON.stringify([PROJ]))
        if (url === `/api/projects/${PROJ.id}`) return new Response(JSON.stringify(WORKSPACE))
        throw new Error(`Unexpected fetch: ${url}`)
      })
    )

    const router = createMemoryRouter(routeConfig, { initialEntries: [`/projects/${PROJ.id}`] })
    render(<RouterProvider router={router} />)

    expect(await screen.findByText("High-concurrency seat booking service.")).toBeInTheDocument()
    const mobileBtn = screen.getByRole("button", { name: /Chat & Trace/i })
    await user.click(mobileBtn)
    expect(await screen.findByText("Architecture Assistant")).toBeInTheDocument()

    // Verify LiveRunMainView heartbeat -> token transitions cleanly
    const store = createRunStreamStore()
    store.setMeta({
      runId: "run-1",
      status: "generating",
      isRunning: true,
      progress: 12,
      currentAgent: "requirements_analyst",
      failedAgent: null,
      errorMessage: null,
    })
    const ts = "2026-12-27T12:00:00Z"
    store.applyEvent({ id: 1, type: "stage_start", stage: "scope", agent: "requirements_analyst", attempt: 1, timestamp: ts })
    store.applyEvent({ type: "heartbeat", stage: "scope", agent: "requirements_analyst", attempt: 1, timestamp: ts, phase: "Loading model / reading prompt...", elapsed_ms: 1500 })

    const onCancel = vi.fn()
    render(<LiveRunMainView streamStore={store} onCancel={onCancel} />)
    expect(await screen.findByText(/Loading model \/ reading prompt/i)).toBeInTheDocument()
    expect(screen.queryByText("Reasoning")).not.toBeInTheDocument()

    store.applyEvent({ id: 2, type: "token", stage: "scope", agent: "requirements_analyst", attempt: 1, timestamp: ts, text: '{"summary":"ok"}' })
    await waitFor(
      () => {
        const blocks = document.querySelectorAll('[data-slot="code-block-code"]')
        const hasTokens = Array.from(blocks).some((el) =>
          el.textContent?.includes('{"summary":"ok"}')
        )
        expect(hasTokens).toBe(true)
      },
      { timeout: 4000 }
    )
    expect(screen.getAllByText("Requirements Analyst")).toHaveLength(1)
  })
})
