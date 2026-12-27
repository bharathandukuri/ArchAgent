export type ProvenanceKind = "given" | "assumed" | "calculated"

export interface OperationSpec {
  id: string
  name: string
  actor: string
  kind: "read" | "write"
  calls_per_user_per_day: number
  payload_kb: number
  description?: string
}

export interface ScaleMetrics {
  dau: number
  dau_reason?: string
  avg_rps: number
  peak_rps: number
  peak_multiplier?: number
  read_write_ratio: string
  avg_payload_kb: number
  daily_storage_gb?: number
  retention_years: number
  p99_latency_ms: number
  availability_sla: string
  provenance?: Record<string, ProvenanceKind>
  assumed_fields: string[]
}

export interface ProjectSummary {
  id: string
  title: string
  slug: string
  prompt_excerpt: string
  latest_version_num: number
  created_at: string
  updated_at: string
}

export interface ProjectMatch {
  project: ProjectSummary
  score: number
  reason: string
}

export interface SpecVersionSummary {
  id: string
  version_num: number
  parent_version_id?: string | null
  user_prompt?: string
  change_summary: string
  created_at: string
}

export interface SpecVersion {
  id: string
  project_id: string
  version_num: number
  parent_version_id: string | null
  user_prompt: string
  scale_metrics: ScaleMetrics
  arch_spec: Record<string, unknown>
  change_summary: string
  created_at: string
}

export interface SequenceDiagramArtifact {
  name: string
  description: string
  code: string
}

export interface CompiledArtifacts {
  hld_mermaid: string
  erd_mermaid: string
  sequence_diagrams: SequenceDiagramArtifact[]
  sql_ddl: string
  openapi_yaml: string
  markdown_doc: string
}

export interface ProjectWorkspaceResponse {
  project: ProjectSummary
  version: SpecVersion
  versions: SpecVersionSummary[]
  artifacts: CompiledArtifacts
}

export interface RefineResponse extends ProjectWorkspaceResponse {
  mutated: boolean
  answer: string
}

export interface ScalePlanResponse extends RefineResponse {
  bottleneck: string
  added_or_changed: string[]
}

export interface HealthStatus {
  status: string
  db: string
  ollama: string
  ollama_model: string
  available_models: string[]
}

export type StreamEventType =
  | "stage_start"
  | "token"
  | "validation_error"
  | "retry"
  | "stage_done"
  | "complete"
  | "error"

export interface StreamEvent<TData = unknown> {
  type: StreamEventType
  stage: string
  attempt: number
  timestamp: string
  message?: string
  text?: string
  error?: string
  duration_ms?: number
  prompt_tokens?: number
  output_tokens?: number
  data?: TData
}

export interface AttemptLog {
  attempt: number
  rawOutput: string
  validationError?: string
  status: "running" | "failed" | "done"
}

export interface StageLog {
  id: string
  stage: string
  status: "running" | "retrying" | "done" | "error"
  startedAtMs: number
  endedAtMs?: number
  durationMs?: number
  promptTokens?: number
  outputTokens?: number
  message?: string
  attempts: AttemptLog[]
}
