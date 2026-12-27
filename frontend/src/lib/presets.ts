import type { ScaleMetrics } from "@/types/arch"

export const EXAMPLE_PROMPTS = [
  {
    title: "URL Shortener",
    description: "High-throughput redirects, custom aliases, and click analytics.",
    prompt:
      "Design a high-throughput URL shortener with custom aliases and click analytics for 1M DAU, 1,500 avg RPS, 6,000 peak RPS, 100:1 read/write ratio, 2 KB payload, 5 year retention, p99 < 80 ms, 99.95% availability.",
  },
  {
    title: "Realtime Team Chat",
    description: "Multi-workspace channels, presence, and message search.",
    prompt:
      "Design a multi-workspace realtime team chat platform with channels, presence, and message search for 250k DAU, 2,000 avg RPS, 8,000 peak RPS, 10:1 read/write ratio, 4 KB payload, 3 year retention, p99 < 120 ms, 99.9% availability.",
  },
  {
    title: "Checkout & Payments",
    description: "Idempotent order processing, inventory locks, and webhooks.",
    prompt:
      "Design an idempotent e-commerce order and payment processing backend with inventory reservation and webhook delivery for 500k DAU, 400 avg RPS, 2,500 peak RPS, 5:1 read/write ratio, 8 KB payload, 7 year retention, p99 < 200 ms, 99.99% availability.",
  },
]

export const DEFAULT_SCALE: ScaleMetrics = {
  dau: 100000,
  avg_rps: 200,
  peak_rps: 800,
  read_write_ratio: "20:1",
  avg_payload_kb: 2,
  retention_years: 5,
  p99_latency_ms: 150,
  availability_sla: "99.9%",
  assumed_fields: [],
}

export type ProjectOptionKey =
  | "design-doc"
  | "hld"
  | "sequence"
  | "database"
  | "api-spec"
  | "assumptions"
  | "refine"
  | "versions"

export const PROJECT_OPTIONS: {
  key: ProjectOptionKey
  label: string
  description: string
}[] = [
  {
    key: "design-doc",
    label: "Design Doc",
    description: "Full Markdown ADR with KaTeX capacity math, callouts, and live editor.",
  },
  {
    key: "hld",
    label: "HLD",
    description: "Layered High-Level Architecture flowchart across edge, compute, async, and data.",
  },
  {
    key: "sequence",
    label: "Sequence Flows",
    description: "Component interaction sequence diagrams for critical request & async flows.",
  },
  {
    key: "database",
    label: "Database",
    description: "Entity-relationship diagram alongside PostgreSQL DDL and indexes.",
  },
  {
    key: "api-spec",
    label: "API Spec",
    description: "OpenAPI 3.1 YAML specification with path parameters and schemas.",
  },
  {
    key: "assumptions",
    label: "Assumptions",
    description: "Edit DAU and operation rates to recalculate derived scale without an LLM call.",
  },
  {
    key: "refine",
    label: "Refine",
    description: "Modify architecture via named mutations or ask read-only critique questions.",
  },
  {
    key: "versions",
    label: "Version History",
    description: "Inspect every version, parent lineage, prompt, and change summary.",
  },
]

export function downloadTextFile(filename: string, content: string, mime = "text/plain") {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
