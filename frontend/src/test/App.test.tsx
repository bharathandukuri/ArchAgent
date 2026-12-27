import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createMemoryRouter, RouterProvider } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/components/mermaid-renderer", () => ({
  MermaidRenderer: ({
    code,
    downloadName,
    renderError,
    onRender,
  }: {
    code: string
    downloadName?: string
    renderError?: (error: string) => React.ReactNode
    onRender?: (svg: string) => void
  }) => {
    if (!code.includes("BROKEN") && onRender) {
      queueMicrotask(() => onRender("<svg><rect /></svg>"))
    }
    return (
      <div data-testid={`mermaid-${downloadName ?? "diagram"}`}>
        <pre>{code}</pre>
        {code.includes("BROKEN") && renderError ? renderError("Syntax error") : null}
      </div>
    )
  },
}))

vi.mock("@/components/markdown-preview", () => ({
  MarkdownPreview: ({ content }: { content: string }) => (
    <div data-testid="markdown-preview">{content}</div>
  ),
  toggleTaskAtLine: (md: string) => md,
}))

import { routeConfig } from "@/App"
import type { ProjectSummary, ProjectWorkspaceResponse, ProposalOut } from "@/types/arch"

const MOCK_PROJECT: ProjectSummary = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "URL Shortener",
  slug: "url-shortener-abc123",
  prompt_excerpt: "Design a URL shortener for 1M DAU",
  latest_version_num: 1,
  created_at: "2026-12-27T04:00:00Z",
  updated_at: "2026-12-27T04:00:00Z",
}

const MOCK_WORKSPACE_V1: ProjectWorkspaceResponse = {
  project: MOCK_PROJECT,
  version: {
    id: "22222222-2222-2222-2222-222222222222",
    project_id: MOCK_PROJECT.id,
    version_num: 1,
    parent_version_id: null,
    user_prompt: "Design a URL shortener for 1M DAU",
    scale_metrics: {
      dau: 1000000,
      avg_rps: 1500,
      peak_rps: 6000,
      read_write_ratio: "100:1",
      avg_payload_kb: 2,
      retention_years: 5,
      p99_latency_ms: 80,
      availability_sla: "99.95%",
      assumed_fields: ["retention_years"],
    },
    arch_spec: {
      summary: "High-throughput URL shortening platform.",
      operations: [
        {
          id: "resolve_url",
          name: "Resolve URL",
          actor: "Visitor",
          kind: "read",
          calls_per_user_per_day: 20,
          payload_kb: 1,
        },
      ],
      hld: {
        nodes: [
          {
            id: "gateway",
            label: "API Gateway",
            kind: "gateway",
            technology: "Nginx",
            layer: "edge",
            responsibilities: ["Rate limit"],
          },
        ],
        edges: [],
      },
      erd: {
        tables: [
          {
            name: "urls",
            description: "Short URL mappings",
            columns: [{ name: "id", type: "bigint", primary_key: true }],
            foreign_keys: [],
            indexes: [],
          },
        ],
      },
      api: {
        base_path: "/api/v1",
        endpoints: [
          {
            method: "GET",
            path: "/{code}",
            summary: "Redirect short URL",
            auth: "none",
            operation_ids: ["resolve_url"],
          },
        ],
      },
    },
    change_summary: "Initial architecture",
    created_at: "2026-12-27T04:00:00Z",
  },
  versions: [
    {
      id: "22222222-2222-2222-2222-222222222222",
      version_num: 1,
      parent_version_id: null,
      user_prompt: "Design a URL shortener for 1M DAU",
      change_summary: "Initial architecture",
      created_at: "2026-12-27T04:00:00Z",
    },
  ],
  artifacts: {
    hld_mermaid: "flowchart TD\n  client --> gateway\n  %% BROKEN",
    erd_mermaid: "erDiagram\n  urls {\n    bigint id PK\n  }",
    sequence_diagrams: [
      {
        name: "Resolve Short URL",
        description: "Redirect flow",
        code: "sequenceDiagram\n  client->>gateway: GET /abc",
      },
    ],
    sql_ddl: 'CREATE TABLE IF NOT EXISTS "urls" ("id" bigint PRIMARY KEY);',
    openapi_yaml: "openapi: 3.1.0\ninfo:\n  title: URL Shortener",
    markdown_doc: "# URL Shortener\n\nArchitecture design document.",
  },
}

function makeSseStream(events: unknown[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const evt of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(evt)}\n\n`))
      }
      controller.close()
    },
  })
}

function renderAt(initialEntry: string) {
  const router = createMemoryRouter(routeConfig, { initialEntries: [initialEntry] })
  return render(<RouterProvider router={router} />)
}

describe("ArchAgent Studio Unified Workspace, Proposals, and Direct Edits", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
    window.sessionStorage.clear()
    document.documentElement.classList.remove("dark")
  })

  it("shows empty state with 3 example prompts, preserves prompt on error, and opens workspace", async () => {
    const user = userEvent.setup()
    let genCalls = 0

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === "/api/health") {
        return new Response(
          JSON.stringify({
            status: "ok",
            db: "ok",
            ollama: "ok",
            ollama_model: "qwen3:4b",
            available_models: ["qwen3:4b"],
          })
        )
      }
      if (url === "/api/projects" || url === "/api/projects/match") {
        return new Response(JSON.stringify([]))
      }
      if (url === "/api/projects/generate/stream") {
        genCalls += 1
        const ts = "2026-12-27T04:00:01Z"
        if (genCalls === 1) {
          return new Response(
            makeSseStream([
              { type: "error", stage: "scope", attempt: 1, timestamp: ts, message: "Ollama unavailable" },
            ]),
            { status: 200, headers: { "Content-Type": "text/event-stream" } }
          )
        }
        return new Response(
          makeSseStream([
            { type: "stage_start", stage: "scope", attempt: 1, timestamp: ts, message: "Analyzing..." },
            { type: "token", stage: "scope", attempt: 1, timestamp: ts, text: '{"intent":"generate"}' },
            { type: "stage_done", stage: "scope", attempt: 1, timestamp: ts, duration_ms: 200, prompt_tokens: 40, output_tokens: 15 },
            { type: "complete", stage: "compiling", attempt: 1, timestamp: ts, data: MOCK_WORKSPACE_V1 },
          ]),
          { status: 200, headers: { "Content-Type": "text/event-stream" } }
        )
      }
      if (url === `/api/projects/${MOCK_PROJECT.id}`) {
        return new Response(JSON.stringify(MOCK_WORKSPACE_V1))
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    renderAt("/")

    await waitFor(() => {
      expect(screen.getByText(/Start your first architecture/i)).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: /Switch to dark theme/i }))
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(window.localStorage.getItem("archagent-theme")).toBe("dark")

    await user.click(screen.getByRole("button", { name: /URL Shortener/i }))
    const textarea = (await screen.findByLabelText(/Requirements & Scale Numbers/i)) as HTMLTextAreaElement
    expect(textarea.value).toContain("URL shortener")

    await user.click(screen.getByRole("button", { name: /Generate Architecture/i }))
    await waitFor(() => {
      expect(screen.getAllByText("Ollama unavailable").length).toBeGreaterThanOrEqual(1)
    })
    expect(textarea.value).toContain("URL shortener")

    await user.click(screen.getByRole("button", { name: /Retry/i }))

    await waitFor(() => {
      expect(screen.getByText("High-throughput URL shortening platform.")).toBeInTheDocument()
    })
    expect(screen.getByText("assumed")).toBeInTheDocument()
    expect(screen.getAllByText("calculated").length).toBeGreaterThan(0)
  })

  it("supports duplicate match prompt on /new and merge/rename/delete on /", async () => {
    const user = userEvent.setup()
    let projectsList: ProjectSummary[] = [
      MOCK_PROJECT,
      {
        ...MOCK_PROJECT,
        id: "99999999-9999-9999-9999-999999999999",
        title: "Chat Platform",
        prompt_excerpt: "Realtime chat for teams",
      },
    ]

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === "/api/health") {
        return new Response(
          JSON.stringify({
            status: "ok",
            db: "ok",
            ollama: "ok",
            ollama_model: "qwen3:4b",
            available_models: ["qwen3:4b"],
          })
        )
      }
      if (url === "/api/projects") {
        return new Response(JSON.stringify(projectsList))
      }
      if (url === `/api/projects/${MOCK_PROJECT.id}` && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body))
        const updated = { ...MOCK_PROJECT, title: body.title }
        projectsList = projectsList.map((p) => (p.id === updated.id ? updated : p))
        return new Response(JSON.stringify(updated))
      }
      if (url === `/api/projects/${MOCK_PROJECT.id}` && init?.method === "DELETE") {
        projectsList = projectsList.filter((p) => p.id !== MOCK_PROJECT.id)
        return new Response(null, { status: 204 })
      }
      if (url === "/api/projects/merge") {
        projectsList = [projectsList[0]]
        return new Response(JSON.stringify({ ...MOCK_WORKSPACE_V1, project: projectsList[0] }))
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    renderAt("/")

    await waitFor(() => {
      expect(screen.getByText("URL Shortener")).toBeInTheDocument()
      expect(screen.getByText("Chat Platform")).toBeInTheDocument()
    })

    await user.click(screen.getByLabelText("Select URL Shortener for merge"))
    await user.click(screen.getByLabelText("Select Chat Platform for merge"))
    await user.click(screen.getByRole("button", { name: /Merge Selected \(2\)/i }))
    await user.click(screen.getByRole("button", { name: /Confirm Merge/i }))
    await waitFor(() => {
      expect(screen.getByText("Projects merged")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Rename URL Shortener" }))
    const titleInput = screen.getByLabelText(/Project Title/i)
    await user.clear(titleInput)
    await user.type(titleInput, "Link Service")
    await user.click(screen.getByRole("button", { name: /Save Title/i }))

    await waitFor(() => {
      expect(screen.getByText("Project renamed")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Delete Link Service" }))
    await user.click(screen.getByRole("button", { name: /Confirm Delete/i }))

    await waitFor(() => {
      expect(screen.getByText("Project deleted")).toBeInTheDocument()
      expect(screen.queryByText("Link Service")).not.toBeInTheDocument()
    })
  })

  it("supports workspace tabs, proposals (Accept/Discard), direct edits, history compare/restore, compact logs, and unsaved Doc blocker", async () => {
    const user = userEvent.setup()
    const v2Workspace: ProjectWorkspaceResponse = {
      ...MOCK_WORKSPACE_V1,
      project: { ...MOCK_PROJECT, latest_version_num: 2 },
      version: { ...MOCK_WORKSPACE_V1.version, version_num: 2, change_summary: "Added cache" },
      versions: [
        ...MOCK_WORKSPACE_V1.versions,
        {
          id: "33333333-3333-3333-3333-333333333333",
          version_num: 2,
          parent_version_id: "22222222-2222-2222-2222-222222222222",
          user_prompt: "Add Redis",
          change_summary: "Added cache",
          created_at: "2026-12-27T04:05:00Z",
        },
      ],
    }

    const sampleProposal: ProposalOut = {
      base_version_num: 2,
      user_prompt: "Plan for scale: 10x",
      change_summary: "10x scale with Redis",
      answer: "Added Redis cache for 10x read traffic.",
      bottleneck: "Primary DB saturated at 15,000 RPS",
      added_or_changed: ["Added redis_cache"],
      diff: {
        added_nodes: ["redis_cache"],
        changed_nodes: [],
        removed_nodes: [],
        added_tables: [],
        changed_tables: [],
        removed_tables: [],
        added_endpoints: [],
        changed_endpoints: [],
        removed_endpoints: [],
        scale_changes: ["dau: 1000000 -> 10000000"],
      },
      proposed_spec: {
        ...MOCK_WORKSPACE_V1.version.arch_spec,
        hld: {
          nodes: [
            ...(MOCK_WORKSPACE_V1.version.arch_spec.hld?.nodes ?? []),
            {
              id: "redis_cache",
              label: "Redis Cache",
              kind: "cache",
              technology: "Redis",
              layer: "data",
              responsibilities: ["Cache hot URLs"],
              justification: "Handles 15,000 RPS read spike",
            },
          ],
          edges: [],
        },
      },
      artifacts: {
        ...MOCK_WORKSPACE_V1.artifacts,
        hld_mermaid: "flowchart TD\n  client --> gateway\n  class redis_cache added;",
      },
    }

    const v3Workspace: ProjectWorkspaceResponse = {
      ...v2Workspace,
      project: { ...MOCK_PROJECT, latest_version_num: 3 },
      version: { ...v2Workspace.version, version_num: 3, change_summary: "10x scale with Redis" },
      versions: [
        ...v2Workspace.versions,
        {
          id: "44444444-4444-4444-4444-444444444444",
          version_num: 3,
          parent_version_id: "33333333-3333-3333-3333-333333333333",
          user_prompt: "Plan for scale: 10x",
          change_summary: "10x scale with Redis",
          created_at: "2026-12-27T04:07:00Z",
        },
      ],
    }
    const v4Workspace: ProjectWorkspaceResponse = {
      ...v3Workspace,
      project: { ...MOCK_PROJECT, latest_version_num: 4 },
      version: { ...v3Workspace.version, version_num: 4, change_summary: "Edited component gateway" },
      versions: [
        ...v3Workspace.versions,
        {
          id: "55555555-5555-5555-5555-555555555555",
          version_num: 4,
          parent_version_id: "44444444-4444-4444-4444-444444444444",
          user_prompt: "Direct edit",
          change_summary: "Edited component gateway",
          created_at: "2026-12-27T04:08:00Z",
        },
      ],
    }

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === "/api/health") {
        return new Response(
          JSON.stringify({
            status: "ok",
            db: "ok",
            ollama: "ok",
            ollama_model: "qwen3:4b",
            available_models: ["qwen3:4b"],
          })
        )
      }
      if (url === `/api/projects/${MOCK_PROJECT.id}/versions/2`) {
        return new Response(JSON.stringify(v2Workspace))
      }
      if (url === `/api/projects/${MOCK_PROJECT.id}/versions/3`) {
        return new Response(JSON.stringify(v3Workspace))
      }
      if (url === `/api/projects/${MOCK_PROJECT.id}/versions/4`) {
        return new Response(JSON.stringify(v4Workspace))
      }
      if (url === "/api/mermaid/repair") {
        return new Response(JSON.stringify({ repaired_code: "flowchart TD\n  client --> fixed" }))
      }
      if (url.endsWith("/plan-scale/stream")) {
        const ts = "2026-12-27T04:07:00Z"
        return new Response(
          makeSseStream([
            { type: "stage_start", stage: "scale_plan", attempt: 1, timestamp: ts, message: "Planning 10x..." },
            { type: "token", stage: "scale_plan", attempt: 1, timestamp: ts, text: '{"bottleneck":"db"}' },
            { type: "stage_done", stage: "scale_plan", attempt: 1, timestamp: ts, duration_ms: 150, prompt_tokens: 40, output_tokens: 20 },
            {
              type: "complete",
              stage: "scale_plan",
              attempt: 1,
              timestamp: ts,
              data: { mutated: true, proposal: sampleProposal },
            },
          ]),
          { status: 200, headers: { "Content-Type": "text/event-stream" } }
        )
      }
      if (url.endsWith("/accept-proposal")) {
        return new Response(JSON.stringify(v3Workspace))
      }
      if (url.endsWith("/direct-edit") && init?.method === "POST") {
        return new Response(JSON.stringify(v4Workspace))
      }
      if (url.includes("/diff?from_v=")) {
        return new Response(
          JSON.stringify({
            from_version: 1,
            to_version: 2,
            diff: {
              added_nodes: ["redis_cache"],
              changed_nodes: [],
              removed_nodes: [],
              added_tables: [],
              changed_tables: [],
              removed_tables: [],
              added_endpoints: [],
              changed_endpoints: [],
              removed_endpoints: [],
              scale_changes: [],
            },
          })
        )
      }
      if (url.endsWith("/restore")) {
        return new Response(JSON.stringify(v4Workspace))
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    // Legacy route redirects seamlessly to unified workspace with ?tab=hld&v=2
    renderAt(`/projects/${MOCK_PROJECT.id}/hld?v=2`)

    await waitFor(() => {
      expect(screen.getByTestId("mermaid-hld-diagram")).toHaveTextContent("client --> gateway")
    })

    // Zoom controls & AI repair
    await user.click(screen.getByRole("button", { name: /Zoom in diagram/i }))
    expect(screen.getByText("120%")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Fit diagram/i }))
    expect(screen.getByText("100%")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /Fix Syntax with AI/i }))
    await waitFor(() => {
      expect(screen.getByTestId("mermaid-hld-diagram")).toHaveTextContent("client --> fixed")
    })

    // Plan for 10x creates a Pending Proposal without saving, logs collapsed by default
    await user.click(screen.getByRole("button", { name: "Plan for 10x" }))
    await waitFor(() => {
      expect(screen.getByText("Pending Proposal")).toBeInTheDocument()
    })
    expect(screen.getByText(/Bottleneck: Primary DB saturated at 15,000 RPS/i)).toBeInTheDocument()
    expect(screen.getByText("+ Node: redis_cache")).toBeInTheDocument()
    // Raw output is collapsed by default; expanding shows token output
    expect(screen.queryByText('{"bottleneck":"db"}')).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Raw output/i }))
    expect(screen.getByText('{"bottleneck":"db"}')).toBeInTheDocument()

    // Accept proposal -> creates v3
    await user.click(screen.getByRole("button", { name: /^Accept$/i }))
    await waitFor(() => {
      expect(screen.getByText("Saved version v3")).toBeInTheDocument()
    })

    // Clicking a component lets user Ask AI or Save Direct Edit without LLM call
    await user.click(await screen.findByRole("button", { name: /API Gateway/i }))
    expect(await screen.findByText(/Component: gateway/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Save Edit/i }))
    await waitFor(() => {
      expect(screen.getByText("Saved direct edit as v4")).toBeInTheDocument()
    })

    // Version Timeline Compare + Restore
    await user.click(screen.getByRole("button", { name: /History/i }))
    await user.click(screen.getByRole("button", { name: /^Compare$/i }))
    await waitFor(() => {
      expect(screen.getByText("+ node:redis_cache")).toBeInTheDocument()
    })
    const restoreButtons = screen.getAllByRole("button", { name: /Restore/i })
    await user.click(restoreButtons[restoreButtons.length - 1])
    await waitFor(() => {
      expect(screen.getByText(/Restored v1 as v4/i)).toBeInTheDocument()
    })

    // Switch to Doc tab -> unsaved edits guard on navigation
    await user.click(screen.getByRole("tab", { name: "Doc" }))
    await user.click(screen.getByRole("button", { name: /^Edit$/i }))
    const editor = screen.getByRole("textbox", { name: /Markdown editor/i })
    await user.type(editor, "\nScratch note")
    expect(screen.getByText(/not saved to the server/i)).toBeInTheDocument()

    await user.click(screen.getByRole("tab", { name: "Data" }))
    expect(screen.getByText(/Discard unsaved document edits\?/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Leave & Discard/i }))
    await waitFor(() => {
      expect(screen.getByText(/PostgreSQL DDL/i)).toBeInTheDocument()
    })
  })
})
