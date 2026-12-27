import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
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

import App from "@/App"
import type { ProjectWorkspaceResponse, RefineResponse } from "@/types/arch"

const MOCK_WORKSPACE_V1: ProjectWorkspaceResponse = {
  project: {
    id: "11111111-1111-1111-1111-111111111111",
    title: "URL Shortener",
    slug: "url-shortener-abc123",
    latest_version_num: 1,
    created_at: "2026-12-27T04:00:00Z",
    updated_at: "2026-12-27T04:00:00Z",
  },
  version: {
    id: "22222222-2222-2222-2222-222222222222",
    project_id: "11111111-1111-1111-1111-111111111111",
    version_num: 1,
    parent_version_id: null,
    user_prompt: "Design a URL shortener",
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
    arch_spec: {},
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
    hld_mermaid: "flowchart TD\n  client --> gateway\n  %% BROKEN",
    erd_mermaid: "erDiagram\n  urls {\n    bigint id PK\n  }",
    sequence_diagrams: [
      {
        name: "Resolve Short URL",
        description: "Cache-aside redirect",
        code: "sequenceDiagram\n  client->>gateway: GET /abc",
      },
    ],
    sql_ddl: "CREATE TABLE IF NOT EXISTS \"urls\" (\"id\" bigint PRIMARY KEY);",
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

describe("ArchAgent Studio App", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("loads health + projects, streams stage logs with retries, switches tabs, and refines", async () => {
    const user = userEvent.setup()

    const refineResp: RefineResponse = {
      ...MOCK_WORKSPACE_V1,
      mutated: true,
      answer: "Added Redis cache layer.",
      project: { ...MOCK_WORKSPACE_V1.project, latest_version_num: 2 },
      version: {
        ...MOCK_WORKSPACE_V1.version,
        version_num: 2,
        change_summary: "Add Redis cache",
      },
      versions: [
        ...MOCK_WORKSPACE_V1.versions,
        {
          id: "33333333-3333-3333-3333-333333333333",
          version_num: 2,
          change_summary: "Add Redis cache",
          created_at: "2026-12-27T04:05:00Z",
        },
      ],
      artifacts: {
        ...MOCK_WORKSPACE_V1.artifacts,
        hld_mermaid: "flowchart TD\n  client --> redis",
      },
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
      if (url === "/api/projects") {
        return new Response(JSON.stringify([]))
      }
      if (url === "/api/projects/generate/stream") {
        const ts = "2026-12-27T04:00:01Z"
        return new Response(
          makeSseStream([
            { type: "stage_start", stage: "scope", attempt: 1, timestamp: ts, message: "Analyzing scale..." },
            { type: "token", stage: "scope", attempt: 1, timestamp: ts, text: '{"intent":"bad"}' },
            { type: "validation_error", stage: "scope", attempt: 1, timestamp: ts, error: "Invalid scale" },
            { type: "retry", stage: "scope", attempt: 2, timestamp: ts, message: "Retrying scope..." },
            { type: "token", stage: "scope", attempt: 2, timestamp: ts, text: '{"intent":"generate"}' },
            { type: "stage_done", stage: "scope", attempt: 2, timestamp: ts, duration_ms: 450, prompt_tokens: 80, output_tokens: 30 },
            { type: "complete", stage: "compiling", attempt: 1, timestamp: ts, data: MOCK_WORKSPACE_V1 },
          ]),
          { status: 200, headers: { "Content-Type": "text/event-stream" } }
        )
      }
      if (url.endsWith("/refine/stream")) {
        const ts = "2026-12-27T04:05:01Z"
        return new Response(
          makeSseStream([
            { type: "stage_start", stage: "refine", attempt: 1, timestamp: ts, message: "Evaluating..." },
            { type: "token", stage: "refine", attempt: 1, timestamp: ts, text: '{"mode":"modify"}' },
            { type: "stage_done", stage: "refine", attempt: 1, timestamp: ts, duration_ms: 300, prompt_tokens: 50, output_tokens: 20 },
            { type: "complete", stage: "refine", attempt: 1, timestamp: ts, data: refineResp },
          ]),
          { status: 200, headers: { "Content-Type": "text/event-stream" } }
        )
      }
      if (url === "/api/mermaid/repair") {
        return new Response(JSON.stringify({ repaired_code: "flowchart TD\n  client --> fixed" }))
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<App />)

    await waitFor(() => {
      expect(screen.getByText(/qwen3:4b/i)).toBeInTheDocument()
    })

    const promptInput = screen.getByPlaceholderText(/Describe the system/i)
    await user.type(promptInput, "Design a URL shortener for 1M DAU")
    await user.click(screen.getByRole("button", { name: /Generate Architecture/i }))

    await waitFor(() => {
      expect(screen.getByTestId("markdown-preview")).toHaveTextContent("# URL Shortener")
    })

    // StreamLogPanel shows separate Attempt 1 (failed + validation error) and Attempt 2 (Retry) + tokens
    expect(screen.getByText("Attempt 1")).toBeInTheDocument()
    expect(screen.getByText("Attempt 2 (Retry)")).toBeInTheDocument()
    expect(screen.getByText("Invalid scale")).toBeInTheDocument()
    expect(screen.getByText("80in / 30out")).toBeInTheDocument()

    // Clear logs works
    await user.click(screen.getByRole("button", { name: /^Clear$/i }))
    expect(screen.queryByText("LLM Stream Logs")).not.toBeInTheDocument()

    // Edit mode with MarkdownToolbar
    await user.click(screen.getByRole("button", { name: /^Edit$/i }))
    const mdEditor = screen.getByRole("textbox", { name: /Markdown editor/i })
    await user.type(mdEditor, "\nExtra note")
    expect(mdEditor).toHaveValue("# URL Shortener\n\nArchitecture design document.\nExtra note")

    // HLD Mermaid repair
    await user.click(screen.getByRole("tab", { name: /HLD/i }))
    await user.click(screen.getByRole("button", { name: /Fix Syntax with AI/i }))
    await waitFor(() => {
      expect(screen.getByTestId("mermaid-hld-diagram")).toHaveTextContent("client --> fixed")
    })

    // Streaming Refine -> v2
    const refineInput = screen.getByPlaceholderText(/Ask a question or request a change/i)
    await user.type(refineInput, "Add Redis cache")
    await user.click(screen.getByRole("button", { name: /Apply \/ Ask/i }))

    await waitFor(() => {
      expect(screen.getByText(/Added Redis cache layer/i)).toBeInTheDocument()
      expect(screen.getByText("Updated → v2")).toBeInTheDocument()
    })
  })

  it("displays SSE stream errors and supports cancelling an active stream", async () => {
    const user = userEvent.setup()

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
        return new Response(JSON.stringify([MOCK_WORKSPACE_V1.project]))
      }
      if (url === "/api/projects/generate/stream") {
        if (init?.signal?.aborted) {
          throw new DOMException("Aborted", "AbortError")
        }
        // Return a stream that stays open until aborted
        const encoder = new TextEncoder()
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({
                    type: "stage_start",
                    stage: "scope",
                    attempt: 1,
                    timestamp: "2026-12-27T04:00:01Z",
                    message: "Running...",
                  })}\n\n`
                )
              )
              init?.signal?.addEventListener("abort", () => {
                controller.error(new DOMException("Aborted", "AbortError"))
              })
            },
          }),
          { status: 200, headers: { "Content-Type": "text/event-stream" } }
        )
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<App />)

    const promptInput = screen.getByPlaceholderText(/Describe the system/i)
    await user.type(promptInput, "Design a real-time chat system")
    await user.click(screen.getByRole("button", { name: /Generate Architecture/i }))

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Cancel/i })).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: /Cancel/i }))

    await waitFor(() => {
      expect(screen.getByText("Generation cancelled.")).toBeInTheDocument()
    })
  })
})
