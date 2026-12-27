import * as React from "react"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createMemoryRouter, RouterProvider } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { routeConfig } from "@/App"
import { AssumptionsTable } from "@/components/AssumptionsTable"
import type { ProjectSummary, ScaleMetrics } from "@/types/arch"

function renderAt(initialEntry: string) {
  const router = createMemoryRouter(routeConfig, { initialEntries: [initialEntry] })
  return render(<RouterProvider router={router} />)
}

const ACTIVE_PROJ: ProjectSummary = {
  id: "p-active",
  title: "Food Delivery Platform",
  slug: "food-delivery-platform-111",
  status: "generating",
  prompt_excerpt: "Food delivery app with live courier tracking",
  latest_version_num: 0,
  latest_run: {
    id: "run-active",
    project_id: "p-active",
    kind: "generate",
    status: "generating",
    user_prompt: "Food delivery app",
    current_agent: "data_modeler",
    failed_agent: null,
    progress: 48,
    error_message: null,
    created_at: "2026-12-27T05:00:00Z",
    started_at: "2026-12-27T05:00:01Z",
    finished_at: null,
  },
  created_at: "2026-12-27T05:00:00Z",
  updated_at: "2026-12-27T05:00:10Z",
}

const INTERRUPTED_PROJ: ProjectSummary = {
  id: "p-interrupted",
  title: "Attendance Tracker",
  slug: "attendance-tracker-222",
  status: "interrupted",
  prompt_excerpt: "College attendance check-in portal",
  latest_version_num: 0,
  latest_run: {
    id: "run-interrupted",
    project_id: "p-interrupted",
    kind: "generate",
    status: "interrupted",
    user_prompt: "College attendance check-in portal",
    current_agent: "api_designer",
    failed_agent: "api_designer",
    progress: 72,
    error_message: "Interrupted by server restart",
    created_at: "2026-12-27T04:00:00Z",
    started_at: "2026-12-27T04:00:01Z",
    finished_at: "2026-12-27T04:01:00Z",
  },
  created_at: "2026-12-27T04:00:00Z",
  updated_at: "2026-12-27T04:01:00Z",
}

const READY_PROJ: ProjectSummary = {
  id: "p-ready",
  title: "Realtime Chat",
  slug: "realtime-chat-333",
  status: "ready",
  prompt_excerpt: "Team chat with presence",
  latest_version_num: 2,
  created_at: "2026-12-27T03:00:00Z",
  updated_at: "2026-12-27T03:05:00Z",
}

describe("Background Runs, Project Filters, Theme, and Assumptions", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
    window.sessionStorage.clear()
    document.documentElement.classList.remove("dark")
  })

  it("filters projects by status (Active, Ready, Failed/Interrupted) and toggles theme", async () => {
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
        if (url === "/api/projects") {
          return new Response(JSON.stringify([ACTIVE_PROJ, INTERRUPTED_PROJ, READY_PROJ]))
        }
        throw new Error(`Unexpected fetch: ${url}`)
      })
    )

    renderAt("/")

    const main = screen.getByRole("main")
    await waitFor(() => {
      expect(within(main).getByText("Food Delivery Platform")).toBeInTheDocument()
    })
    expect(within(main).getByText("Attendance Tracker")).toBeInTheDocument()
    expect(within(main).getByText("Realtime Chat")).toBeInTheDocument()

    // Filter to Failed/Interrupted
    await user.click(screen.getByRole("tab", { name: /^Failed \/ Interrupted$/i }))
    expect(within(main).queryByText("Food Delivery Platform")).not.toBeInTheDocument()
    expect(within(main).getByText("Attendance Tracker")).toBeInTheDocument()
    expect(within(main).queryByText("Realtime Chat")).not.toBeInTheDocument()

    // Filter to Active / Generating
    await user.click(screen.getByRole("tab", { name: /^Active$/i }))
    expect(within(main).getByText("Food Delivery Platform")).toBeInTheDocument()
    expect(within(main).queryByText("Attendance Tracker")).not.toBeInTheDocument()

    // Toggle theme from header
    await user.click(screen.getByRole("button", { name: /Switch to dark theme/i }))
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(["light", "dark", "system"]).toContain(window.localStorage.getItem("archagent-theme"))
  })

  it("shows empty-state example prompts on / and fills /new prompt via suggestion chip", async () => {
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
        if (url === "/api/projects") {
          return new Response(JSON.stringify([]))
        }
        throw new Error(`Unexpected fetch: ${url}`)
      })
    )

    renderAt("/")
    expect(await screen.findByText(/Start your first architecture/i)).toBeInTheDocument()

    // Click an example prompt card on empty state -> navigates to /new with prompt prefilled
    const exampleButtons = screen.getAllByRole("button", { name: /URL Shortener|Food Delivery|Rate Limiter|Real-Time Chat/i })
    await user.click(exampleButtons[0])
    const promptBox = await screen.findByRole("textbox", { name: /Requirements & Scale Numbers/i })
    expect((promptBox as HTMLTextAreaElement).value.length).toBeGreaterThan(10)
  })

  it("recalculates derived RPS and storage preview live in AssumptionsTable without LLM call", async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockResolvedValue(undefined)
    const scale: ScaleMetrics = {
      dau: 1000,
      avg_rps: 0.1,
      peak_rps: 0.4,
      peak_multiplier: 4,
      read_write_ratio: "1:1",
      avg_payload_kb: 10,
      daily_storage_gb: 0.01,
      retention_years: 3,
      p99_latency_ms: 150,
      availability_sla: "99.9%",
      provenance: { dau: "assumed" },
      assumed_fields: ["dau"],
    }
    const operations = [
      {
        id: "place_order",
        name: "Place Order",
        actor: "Customer",
        kind: "write" as const,
        calls_per_user_per_day: 2,
        payload_kb: 8,
      },
    ]

    render(
      <AssumptionsTable
        scale={scale}
        operations={operations}
        saving={false}
        onSave={onSave}
      />
    )

    expect(screen.getByText(/No LLM call/i)).toBeInTheDocument()
    const dauInput = screen.getByLabelText(/DAU \(assumed\)/i)
    fireEvent.change(dauInput, { target: { value: "86400" } })

    // 86,400 DAU * 2 calls/day / 86,400s = 2 avg RPS, 8 peak RPS
    expect(screen.getByText("2")).toBeInTheDocument()
    expect(screen.getByText("8")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /Recalculate & Save Version/i }))
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          dau: 86400,
        })
      )
    })
  })

  it("reconnects to active background run stream on /projects/:id and supports cancelling", async () => {
    const user = userEvent.setup()
    let cancelCalled = false

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === "/api/health") {
        return new Response(
          JSON.stringify({ status: "ok", db: "ok", ollama: "ok", ollama_model: "qwen3:4b", available_models: ["qwen3:4b"] })
        )
      }
      if (url === `/api/projects/${ACTIVE_PROJ.id}`) {
        return new Response(
          JSON.stringify({
            project: ACTIVE_PROJ,
            version: null,
            versions: [],
            artifacts: null,
            active_run: ACTIVE_PROJ.latest_run,
            runs: [ACTIVE_PROJ.latest_run],
          })
        )
      }
      if (url.startsWith(`/api/runs/${ACTIVE_PROJ.latest_run!.id}/stream`)) {
        const ts = "2026-12-27T05:00:05Z"
        const encoder = new TextEncoder()
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  id: 10,
                  type: "stage_start",
                  stage: "erd",
                  agent: "data_modeler",
                  attempt: 1,
                  timestamp: ts,
                  message: "Modeling PostgreSQL tables...",
                })}\n\n`
              )
            )
          },
        })
        return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } })
      }
      if (url === `/api/runs/${ACTIVE_PROJ.latest_run!.id}/cancel` && init?.method === "POST") {
        cancelCalled = true
        return new Response(JSON.stringify({ cancelled: true }))
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    renderAt(`/projects/${ACTIVE_PROJ.id}`)

    expect(await screen.findByText(/Generating Architecture/i)).toBeInTheDocument()
    expect(await screen.findByText("Running Data Modeler")).toBeInTheDocument()

    const cancelButtons = await screen.findAllByRole("button", { name: /^Cancel$/i })
    await user.click(cancelButtons[0])
    await waitFor(() => {
      expect(cancelCalled).toBe(true)
    })
  })

  it("streams live shadcn Trace tokens and reasoning under React.StrictMode and shows loading/heartbeat before first token", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === "/api/health") {
        return new Response(
          JSON.stringify({ status: "ok", db: "ok", ollama: "ok", ollama_model: "qwen3:4b", available_models: ["qwen3:4b"] })
        )
      }
      if (url === `/api/projects/${ACTIVE_PROJ.id}`) {
        return new Response(
          JSON.stringify({
            project: ACTIVE_PROJ,
            version: null,
            versions: [],
            artifacts: null,
            active_run: ACTIVE_PROJ.latest_run,
            runs: [ACTIVE_PROJ.latest_run],
          })
        )
      }
      if (url.startsWith(`/api/runs/${ACTIVE_PROJ.latest_run!.id}/stream`)) {
        const ts = "2026-12-27T05:00:05Z"
        const encoder = new TextEncoder()
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            for (const evt of [
              { id: 1, seq: 1, type: "stage_start", stage: "erd", agent: "data_modeler", attempt: 1, timestamp: ts, message: "Modeling PostgreSQL tables..." },
              { type: "heartbeat", stage: "erd", agent: "data_modeler", attempt: 1, timestamp: ts, phase: "Loading model / reading prompt...", elapsed_ms: 2100 },
            ]) {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(evt)}\n\n`))
            }
            setTimeout(() => {
              for (const evt of [
                { id: 2, seq: 2, type: "thinking", stage: "erd", agent: "data_modeler", attempt: 1, timestamp: ts, text: "Designing orders and users FKs" },
                { id: 3, seq: 3, type: "token", stage: "erd", agent: "data_modeler", attempt: 1, timestamp: ts, text: '{"tables":["orders"]}' },
              ]) {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(evt)}\n\n`))
              }
            }, 40)
          },
        })
        return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } })
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal("fetch", fetchMock)

    const router = createMemoryRouter(routeConfig, { initialEntries: [`/projects/${ACTIVE_PROJ.id}`] })
    render(
      <React.StrictMode>
        <RouterProvider router={router} />
      </React.StrictMode>
    )

    // Before first token arrives, main view displays Loading model / reading prompt
    await waitFor(
      () => {
        expect(screen.getAllByText(/Loading model \/ reading prompt/i).length).toBeGreaterThan(0)
      },
      { timeout: 4000 }
    )
    // Even under StrictMode unmount/remount, stream delivers thinking and raw tokens into Trace
    await waitFor(
      () => {
        expect(screen.getAllByText("Designing orders and users FKs").length).toBeGreaterThan(0)
        const blocks = document.querySelectorAll('[data-slot="code-block-code"]')
        const hasTokens = Array.from(blocks).some((el) =>
          el.textContent?.includes('{"tables":["orders"]}')
        )
        expect(hasTokens).toBe(true)
      },
      { timeout: 4000 }
    )
  })
})
