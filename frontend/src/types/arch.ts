export interface ScaleMetrics {
  dau: number
  avg_rps: number
  peak_rps: number
  read_write_ratio: string
  avg_payload_kb: number
  retention_years: number
  p99_latency_ms: number
  availability_sla: string
  assumed_fields: string[]
}

export interface ProjectSummary {
  id: string
  title: string
  slug: string
  latest_version_num: number
  created_at: string
  updated_at: string
}

export interface SpecVersionSummary {
  id: string
  version_num: number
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

export interface HealthStatus {
  status: string
  db: string
  ollama: string
  ollama_model: string
  available_models: string[]
}

export interface StreamProgressEvent {
  type: "progress" | "complete" | "error"
  stage?: string
  message?: string
  data?: ProjectWorkspaceResponse
}
