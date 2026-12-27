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

export interface HLDNode {
  id: string
  label: string
  kind:
    | "client"
    | "cdn"
    | "gateway"
    | "service"
    | "database"
    | "cache"
    | "queue"
    | "object_store"
    | "worker"
    | "external"
  technology: string
  layer: "edge" | "compute" | "async" | "data"
  responsibilities: string[]
  justification?: string
}

export interface HLDEdge {
  source: string
  target: string
  protocol: string
  label: string
  async_flow?: boolean
}

export interface ColumnSpec {
  name: string
  type: string
  nullable?: boolean
  primary_key?: boolean
  unique?: boolean
  description?: string
}

export interface ForeignKeySpec {
  column: string
  references_table: string
  references_column: string
}

export interface TableSpec {
  name: string
  description?: string
  columns: ColumnSpec[]
  foreign_keys: ForeignKeySpec[]
  indexes: string[][]
}

export interface EndpointSpec {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  path: string
  summary: string
  auth?: string
  request_schema?: Record<string, string>
  response_schema?: Record<string, string>
  status_codes?: number[]
  operation_ids?: string[]
}

export interface SequenceStep {
  actor_from: string
  actor_to: string
  message: string
  is_async?: boolean
  is_return?: boolean
}

export interface SequenceFlow {
  name: string
  description: string
  steps: SequenceStep[]
}

export interface ArchSpecData {
  title?: string
  summary?: string
  actors?: string[]
  operations?: OperationSpec[]
  scale_metrics?: ScaleMetrics
  hld?: { nodes: HLDNode[]; edges: HLDEdge[] }
  erd?: { tables: TableSpec[] }
  lld?: { flows: SequenceFlow[] }
  api?: { base_path?: string; endpoints: EndpointSpec[] }
  tradeoffs?: string[]
  risks?: string[]
  [key: string]: unknown
}

export interface SpecVersion {
  id: string
  project_id: string
  version_num: number
  parent_version_id: string | null
  user_prompt: string
  scale_metrics: ScaleMetrics
  arch_spec: ArchSpecData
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

export interface SpecDiff {
  added_nodes: string[]
  changed_nodes: string[]
  removed_nodes: string[]
  added_tables: string[]
  changed_tables: string[]
  removed_tables: string[]
  added_endpoints: string[]
  changed_endpoints: string[]
  removed_endpoints: string[]
  scale_changes: string[]
}

export interface ProposalOut {
  base_version_num: number
  user_prompt: string
  change_summary: string
  answer: string
  bottleneck?: string | null
  added_or_changed: string[]
  diff: SpecDiff
  proposed_spec: ArchSpecData
  artifacts: CompiledArtifacts
}

export interface ProposalStreamResult {
  mutated: true
  proposal: ProposalOut
}

export interface RefineResponse extends ProjectWorkspaceResponse {
  mutated: boolean
  answer: string
}

export interface ScalePlanResponse extends RefineResponse {
  bottleneck: string
  added_or_changed: string[]
}

export type RefineStreamResult = RefineResponse | ProposalStreamResult
export type ScalePlanStreamResult = ScalePlanResponse | ProposalStreamResult

export interface VersionDiffResponse {
  from_version: number
  to_version: number
  diff: SpecDiff
}

export type MutationOp =
  | { op: "upsert_node"; node: HLDNode }
  | { op: "remove_node"; node_id: string }
  | { op: "add_edge"; edge: HLDEdge }
  | { op: "remove_edge"; source: string; target: string }
  | { op: "upsert_table"; table: TableSpec }
  | { op: "remove_table"; table_name: string }
  | { op: "upsert_endpoint"; endpoint: EndpointSpec }
  | { op: "remove_endpoint"; method: EndpointSpec["method"]; path: string }
  | { op: "upsert_sequence_flow"; flow: SequenceFlow }
  | { op: "remove_sequence_flow"; name: string }

export interface MutationBatch {
  change_summary: string
  operations: MutationOp[]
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
