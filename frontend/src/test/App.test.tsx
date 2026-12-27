import { render, screen, waitFor, within } from "@testing-library/react"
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
import type { AgentRunSummary, ProjectSummary, ProjectWorkspaceResponse, ProposalOut } from "@/types/arch"

const MOCK_PROJECT: ProjectSummary = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "URL Shortener",
  slug: "url-shortener-abc123",
  status: "ready",
  prompt_excerpt: "Design a URL shortener for 1M DAU",
  latest_version_num: 1,
  created_at: "2026-12-27T04:00:00Z",
  updated_at: "2026-12-27T04:00:00Z",
}

const MOCK_RUN_QUEUED: AgentRunSummary = {
  id: "aaaa1111-1111-1111-1111-111111111111",
  project_id: MOCK_PROJECT.id,
  kind: "generate",
  status: "queued",
  user_prompt: "Design a URL shortener for 1M DAU",
  current_agent: "requirements_analyst",
  failed_agent: null,
  progress: 0,
  error_message: null,
  created_at: "2026-12-27T04:00:00Z",
  started_at: null,
  finished_at: null,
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

describe("ArchAgent Studio AI Elements, Background Runs, and Workspace", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
    window.sessionStorage.clear()
    document.documentElement.classList.remove("dark")
  })

  it("enqueues background run from /new, preserves prompt on error, streams Trace + Reasoning, and lands on workspace", async () => {
    const user = userEvent.setup()
    let enqueueCalls = 0
    let projectLoadedAfterStream = false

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
      if (url === "/api/runs/generate") {
        enqueueCalls += 1
        if (enqueueCalls === 1) {
          return new Response(JSON.stringify({ detail: "Queue busy" }), { status: 503 })
        }
        return new Response(
          JSON.stringify({
            project: { ...MOCK_PROJECT, status: "queued", latest_version_num: 0, latest_run: MOCK_RUN_QUEUED },
            run: MOCK_RUN_QUEUED,
          }),
          { status: 202 }
        )
      }
      if (url === `/api/projects/${MOCK_PROJECT.id}`) {
        if (!projectLoadedAfterStream) {
          return new Response(
            JSON.stringify({
              project: { ...MOCK_PROJECT, status: "generating", latest_version_num: 0 },
              version: null,
              versions: [],
              artifacts: null,
              active_run: MOCK_RUN_QUEUED,
              runs: [MOCK_RUN_QUEUED],
            })
          )
        }
        return new Response(JSON.stringify(MOCK_WORKSPACE_V1))
      }
      if (url.startsWith(`/api/runs/${MOCK_RUN_QUEUED.id}/stream`)) {
        const ts = "2026-12-27T04:00:01Z"
        projectLoadedAfterStream = true
        return new Response(
          makeSseStream([
            {
              id: 1,
              type: "stage_start",
              stage: "scope",
              agent: "requirements_analyst",
              attempt: 1,
              timestamp: ts,
              message: "Analyzing...",
            },
            {
              id: 2,
              type: "thinking",
              stage: "scope",
              agent: "requirements_analyst",
              attempt: 1,
              timestamp: ts,
              text: "Detecting latency constraints.",
            },
            {
              id: 3,
              type: "token",
              stage: "scope",
              agent: "requirements_analyst",
              attempt: 1,
              timestamp: ts,
              text: '{"intent":"generate"}',
            },
            {
              id: 4,
              type: "stage_done",
              stage: "scope",
              agent: "requirements_analyst",
              attempt: 1,
              timestamp: ts,
              duration_ms: 200,
              prompt_tokens: 40,
              output_tokens: 15,
            },
            {
              id: 5,
              type: "complete",
              stage: "compiling",
              attempt: 1,
              timestamp: ts,
              data: MOCK_WORKSPACE_V1,
            },
          ]),
          { status: 200, headers: { "Content-Type": "text/event-stream" } }
        )
      }
      if (url.startsWith(`/api/runs/${MOCK_RUN_QUEUED.id}?`)) {
        return new Response(
          JSON.stringify({ ...MOCK_RUN_QUEUED, status: "ready", progress: 100, events: [] })
        )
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

    await user.click(screen.getByRole("button", { name: /URL Shortener/i }))
    const textarea = (await screen.findByLabelText(/Requirements & Scale Numbers/i)) as HTMLTextAreaElement
    expect(textarea.value).toContain("URL shortener")

    await user.click(screen.getByRole("button", { name: /Generate Architecture/i }))
    await waitFor(() => {
      expect(screen.getByText("Queue busy")).toBeInTheDocument()
    })
    expect(textarea.value).toContain("URL shortener")

    await user.click(screen.getByRole("button", { name: /Retry/i }))

    await waitFor(() => {
      expect(screen.getByText("High-throughput URL shortening platform.")).toBeInTheDocument()
    })
    // Subagent trace step appears cleanly in side panel
    expect(screen.getByText("Requirements Analyst")).toBeInTheDocument()
  })

  it("supports status filters, active Cancel, failed Retry, merge, rename, and delete on /", async () => {
    const user = userEvent.setup()
    const failedRun: AgentRunSummary = {
      ...MOCK_RUN_QUEUED,
      id: "bbbb2222-2222-2222-2222-222222222222",
      status: "failed",
      failed_agent: "data_modeler",
      current_agent: "data_modeler",
      progress: 45,
      error_message: "ERD failed",
    }
    let projectsList: ProjectSummary[] = [
      MOCK_PROJECT,
      {
        ...MOCK_PROJECT,
        id: "99999999-9999-9999-9999-999999999999",
        title: "Chat Platform",
        status: "failed",
        latest_version_num: 0,
        prompt_excerpt: "Realtime chat for teams",
        latest_run: failedRun,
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
      if (url === `/api/runs/${failedRun.id}/retry`) {
        return new Response(JSON.stringify({ ...failedRun, status: "queued" }))
      }
      if (url === `/api/projects/99999999-9999-9999-9999-999999999999`) {
        return new Response(
          JSON.stringify({
            project: projectsList[1],
            version: null,
            versions: [],
            artifacts: null,
            active_run: failedRun,
            runs: [failedRun],
          })
        )
      }
      if (url.startsWith(`/api/runs/${failedRun.id}?`)) {
        return new Response(JSON.stringify({ ...failedRun, events: [] }))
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

    const main = screen.getByRole("main")
    await waitFor(() => {
      expect(within(main).getByText("URL Shortener")).toBeInTheDocument()
      expect(within(main).getByText("Chat Platform")).toBeInTheDocument()
    })

    // Filter to Failed / Interrupted
    await user.click(screen.getByRole("tab", { name: /Failed \/ Interrupted/i }))
    expect(within(main).queryByText("URL Shortener")).not.toBeInTheDocument()
    expect(within(main).getByText("Chat Platform")).toBeInTheDocument()

    // Reset filter to All
    await user.click(screen.getByRole("tab", { name: /^All$/i }))
    expect(within(main).getByText("URL Shortener")).toBeInTheDocument()

    // Merge selected
    await user.click(screen.getByLabelText("Select URL Shortener for merge"))
    await user.click(screen.getByLabelText("Select Chat Platform for merge"))
    await user.click(screen.getByRole("button", { name: /Merge Selected \(2\)/i }))
    await user.click(screen.getByRole("button", { name: /Confirm Merge/i }))
    await waitFor(() => {
      expect(screen.getByText("Projects merged")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Actions for URL Shortener" }))
    await user.click(await screen.findByRole("menuitem", { name: "Rename URL Shortener" }))
    const titleInput = screen.getByLabelText(/Project Title/i)
    await user.clear(titleInput)
    await user.type(titleInput, "Link Service")
    await user.click(screen.getByRole("button", { name: /Save Title/i }))
    await waitFor(() => {
      expect(screen.getByText("Project renamed")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Actions for Link Service" }))
    await user.click(await screen.findByRole("menuitem", { name: "Delete Link Service" }))
    await user.click(screen.getByRole("button", { name: /Confirm Delete/i }))
    await waitFor(() => {
      expect(screen.getByText("Project deleted")).toBeInTheDocument()
    })
  })

  it("supports workspace Trace/Plan/Confirmation, direct edits, Checkpoint restore, and unsaved Doc blocker", async () => {
    const user = userEvent.setup()
    const v2Workspace: ProjectWorkspaceResponse = {
      ...MOCK_WORKSPACE_V1,
      project: { ...MOCK_PROJECT, latest_version_num: 2 },
      version: { ...MOCK_WORKSPACE_V1.version!, version_num: 2, change_summary: "Added cache" },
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

    const scaleRun: AgentRunSummary = {
      ...MOCK_RUN_QUEUED,
      id: "cccc3333-3333-3333-3333-333333333333",
      kind: "plan_scale",
      status: "queued",
      user_prompt: "Plan for scale: 10x",
    }

    const sampleProposal: ProposalOut = {
      base_version_num: 2,
      user_prompt: "Plan for scale: 10x",
      change_summary: "10x scale with Redis",
      answer: "Added Redis cache for 10x read traffic.",
      bottleneck: "Primary DB saturated at 15,000 RPS",
      plan_steps: ["Add Redis node in compute/data layer"],
      affected_agents: ["system_architect"],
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
        ...MOCK_WORKSPACE_V1.version!.arch_spec,
        hld: {
          nodes: [
            ...(MOCK_WORKSPACE_V1.version!.arch_spec.hld?.nodes ?? []),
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
        ...MOCK_WORKSPACE_V1.artifacts!,
        hld_mermaid: "flowchart TD\n  client --> gateway\n  class redis_cache added;",
      },
    }

    const v3Workspace: ProjectWorkspaceResponse = {
      ...v2Workspace,
      project: { ...MOCK_PROJECT, latest_version_num: 3 },
      version: { ...v2Workspace.version!, version_num: 3, change_summary: "10x scale with Redis" },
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
      version: { ...v3Workspace.version!, version_num: 4, change_summary: "Edited component gateway" },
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
      if (url === `/api/projects/${MOCK_PROJECT.id}/runs` && init?.method === "POST") {
        return new Response(JSON.stringify({ project: v2Workspace.project, run: scaleRun }), {
          status: 202,
        })
      }
      if (url.startsWith(`/api/runs/${scaleRun.id}/stream`)) {
        const ts = "2026-12-27T04:07:00Z"
        return new Response(
          makeSseStream([
            { id: 1, type: "stage_start", stage: "scale_plan", agent: "scale_plan", attempt: 1, timestamp: ts, message: "Planning 10x..." },
            { id: 2, type: "token", stage: "scale_plan", agent: "scale_plan", attempt: 1, timestamp: ts, text: '{"bottleneck":"db"}' },
            { id: 3, type: "stage_done", stage: "scale_plan", agent: "scale_plan", attempt: 1, timestamp: ts, duration_ms: 150, prompt_tokens: 40, output_tokens: 20 },
            {
              id: 4,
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
      if (url.includes(`/api/projects/${MOCK_PROJECT.id}/files`)) {
        return new Response(
          JSON.stringify({
            project_slug: MOCK_PROJECT.slug,
            version_num: 4,
            compared_to_version_num: 3,
            removed_files: [],
            files: [
              {
                path: `${MOCK_PROJECT.slug}/diagrams/hld.mmd`,
                name: "hld.mmd",
                language: "mermaid",
                status: "changed",
                content: "flowchart TD\n  client --> gateway",
              },
              {
                path: `${MOCK_PROJECT.slug}/database/schema.sql`,
                name: "schema.sql",
                language: "sql",
                status: "unchanged",
                content: 'CREATE TABLE IF NOT EXISTS "urls" ("id" bigint PRIMARY KEY);',
              },
            ],
          })
        )
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    renderAt(`/projects/${MOCK_PROJECT.id}/hld?v=2`)

    await waitFor(() => {
      expect(screen.getByTestId("mermaid-hld-diagram")).toHaveTextContent("client --> gateway")
    })

    // Plan for 10x runs via background run + SSE -> renders AI Elements ConfirmationCard
    await user.click(screen.getByRole("button", { name: "Plan for 10x" }))
    await waitFor(() => {
      expect(screen.getByText("Pending Proposal")).toBeInTheDocument()
    })
    expect(screen.getByText("+ Node: redis_cache")).toBeInTheDocument()
    // Raw output inside Trace is collapsed by default
    expect(screen.queryByText('{"bottleneck":"db"}')).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /^Accept$/i }))
    await waitFor(() => {
      expect(screen.getByText("Saved version v3")).toBeInTheDocument()
    })

    await user.click(await screen.findByRole("button", { name: /^API Gateway/i }))
    expect(await screen.findByText(/Component: gateway/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Save Edit/i }))
    await waitFor(() => {
      expect(screen.getByText("Saved direct edit as v4")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("tab", { name: "Overview" }))
    expect(await screen.findByText("High-throughput URL shortening platform.")).toBeInTheDocument()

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

    await user.click(screen.getByRole("tab", { name: "Doc" }))
    await user.click(screen.getByRole("button", { name: /^Edit$/i }))
    const editor = screen.getByRole("textbox", { name: /Markdown editor/i }) as HTMLTextAreaElement
    await user.click(editor)
    expect(editor).toHaveFocus()
    await user.type(editor, "\nScratch note")
    expect(editor.value).toContain("Scratch note")
    expect(await screen.findByText(/Local scratch edits/i)).toBeInTheDocument()

    await user.click(screen.getByRole("tab", { name: "Data" }))
    expect(await screen.findByText(/Discard unsaved document edits\?/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Leave & Discard/i }))
    await waitFor(() => {
      expect(screen.getByText(/PostgreSQL DDL/i)).toBeInTheDocument()
    })

    // Switch to Files tab -> File Tree + CodeBlock + Download all (.zip)
    await user.click(screen.getByRole("tab", { name: "Files" }))
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^hld\.mmd/i })).toBeInTheDocument()
    })
    expect(screen.getByRole("link", { name: /Download all \(\.zip\)/i })).toHaveAttribute(
      "href",
      expect.stringContaining("/files.zip?v=4")
    )
    await user.click(screen.getByRole("button", { name: /^schema\.sql/i }))
    expect(await screen.findByText(`${MOCK_PROJECT.slug}/database/schema.sql`)).toBeInTheDocument()
  }, 15000)
})
