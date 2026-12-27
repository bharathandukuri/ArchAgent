import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/components/mermaid-renderer", () => ({
  MermaidRenderer: ({
    code,
    downloadName,
    renderError,
  }: {
    code: string
    downloadName?: string
    renderError?: (error: string) => React.ReactNode
  }) => (
    <div data-testid={`mermaid-${downloadName ?? "diagram"}`}>
      <pre>{code}</pre>
      {code.includes("BROKEN") && renderError ? renderError("Syntax error") : null}
    </div>
  ),
}))

vi.mock("@/components/markdown-preview", () => ({
  MarkdownPreview: ({ content }: { content: string }) => (
    <div data-testid="markdown-preview">{content}</div>
  ),
  toggleTaskAtLine: (md: string) => md,
}))

import { AppRoutes } from "@/App"
import type { ProjectSummary, ProjectWorkspaceResponse, RefineResponse } from "@/types/arch"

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
    arch_spec: { summary: "High-throughput URL shortening platform." },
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
        description: "Cache-aside redirect",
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
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppRoutes />
    </MemoryRouter>
  )
}

describe("ArchAgent Studio Router & Pages", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("shows empty state with 3 example prompts, generates on /new, and opens project overview", async () => {
    const user = userEvent.setup()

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
      if (url === "/api/projects") {
        return new Response(JSON.stringify([]))
      }
      if (url === "/api/projects/generate/stream") {
        const ts = "2026-12-27T04:00:01Z"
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

    // Pick one of the 3 example prompts -> navigates to /new with prompt prefilled
    await user.click(screen.getByRole("button", { name: /URL Shortener/i }))
    const textarea = await screen.findByLabelText(/Requirements & Scale Numbers/i)
    expect((textarea as HTMLTextAreaElement).value).toContain("URL shortener")

    // Scale overrides collapsed by default
    expect(screen.queryByLabelText("DAU")).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /Generate Architecture/i }))

    // Navigates to /projects/:id overview with assumed marker and 7 option cards
    await waitFor(() => {
      expect(screen.getByText("High-throughput URL shortening platform.")).toBeInTheDocument()
    })
    expect(screen.getByText("Assumed")).toBeInTheDocument()
    expect(screen.getByText("Design Doc")).toBeInTheDocument()
    expect(screen.getByText("Version History")).toBeInTheDocument()
  })

  it("supports search, rename, and delete with confirmation on /", async () => {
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
      throw new Error(`Unexpected fetch: ${url} (${init?.method ?? "GET"})`)
    })
    vi.stubGlobal("fetch", fetchMock)

    renderAt("/")

    await waitFor(() => {
      expect(screen.getByText("URL Shortener")).toBeInTheDocument()
      expect(screen.getByText("Chat Platform")).toBeInTheDocument()
    })

    // Search filters projects
    await user.type(screen.getByLabelText(/Search projects/i), "Chat")
    expect(screen.queryByText("URL Shortener")).not.toBeInTheDocument()
    expect(screen.getByText("Chat Platform")).toBeInTheDocument()
    await user.clear(screen.getByLabelText(/Search projects/i))

    // Rename URL Shortener
    await user.click(screen.getByRole("button", { name: "Rename URL Shortener" }))
    const titleInput = screen.getByLabelText(/Project Title/i)
    await user.clear(titleInput)
    await user.type(titleInput, "Link Service")
    await user.click(screen.getByRole("button", { name: /Save Title/i }))

    await waitFor(() => {
      expect(screen.getByText("Link Service")).toBeInTheDocument()
    })

    // Delete with confirmation
    await user.click(screen.getByRole("button", { name: "Delete Link Service" }))
    await user.click(screen.getByRole("button", { name: /Confirm Delete/i }))

    await waitFor(() => {
      expect(screen.queryByText("Link Service")).not.toBeInTheDocument()
    })
  })

  it("restores /projects/:id/:option?v=2, switches options, repairs HLD, and refines", async () => {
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
    const refineResp: RefineResponse = {
      ...v2Workspace,
      mutated: false,
      answer: "Redis reduces Postgres hot-key load.",
    }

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
      if (url === `/api/projects/${MOCK_PROJECT.id}/versions/2`) {
        return new Response(JSON.stringify(v2Workspace))
      }
      if (url === "/api/mermaid/repair") {
        return new Response(JSON.stringify({ repaired_code: "flowchart TD\n  client --> fixed" }))
      }
      if (url.endsWith("/refine/stream")) {
        const ts = "2026-12-27T04:06:00Z"
        return new Response(
          makeSseStream([
            { type: "stage_start", stage: "refine", attempt: 1, timestamp: ts, message: "Evaluating..." },
            { type: "stage_done", stage: "refine", attempt: 1, timestamp: ts, duration_ms: 150, prompt_tokens: 30, output_tokens: 10 },
            { type: "complete", stage: "refine", attempt: 1, timestamp: ts, data: refineResp },
          ]),
          { status: 200, headers: { "Content-Type": "text/event-stream" } }
        )
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    renderAt(`/projects/${MOCK_PROJECT.id}/hld?v=2`)

    await waitFor(() => {
      expect(screen.getByTestId("mermaid-hld-diagram")).toHaveTextContent("client --> gateway")
    })
    expect(screen.getByText("v2")).toBeInTheDocument()

    // Repair HLD
    await user.click(screen.getByRole("button", { name: /Fix Syntax with AI/i }))
    await waitFor(() => {
      expect(screen.getByTestId("mermaid-hld-diagram")).toHaveTextContent("client --> fixed")
    })

    // Quick switch to Design Doc and toggle Edit mode
    await user.click(screen.getByRole("button", { name: "Design Doc" }))
    await user.click(screen.getByRole("button", { name: /^Edit$/i }))
    expect(screen.getByRole("textbox", { name: /Markdown editor/i })).toBeInTheDocument()

    // Quick switch to Refine and run Q&A
    await user.click(screen.getByRole("button", { name: "Refine" }))
    await user.type(
      screen.getByPlaceholderText(/Ask a question or request a change/i),
      "Why Redis?"
    )
    await user.click(screen.getByRole("button", { name: /Apply \/ Ask/i }))
    await waitFor(() => {
      expect(screen.getByText("Redis reduces Postgres hot-key load.")).toBeInTheDocument()
    })
  })
})
