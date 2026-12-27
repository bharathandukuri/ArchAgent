import type {
  ArchSpecData,
  HealthStatus,
  MutationBatch,
  OperationSpec,
  ProjectMatch,
  ProjectSummary,
  ProjectWorkspaceResponse,
  RefineResponse,
  RefineStreamResult,
  ScaleMetrics,
  ScalePlanStreamResult,
  StreamEvent,
  VersionDiffResponse,
} from "@/types/arch"

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `Request failed (${res.status})`
    try {
      const body = await res.json()
      if (body?.detail) detail = String(body.detail)
    } catch {
      // ignore parse error
    }
    throw new Error(detail)
  }
  return res.json() as Promise<T>
}

async function consumeSseStream<TComplete>(
  res: Response,
  onEvent: (event: StreamEvent<TComplete>) => void
): Promise<TComplete> {
  if (!res.ok) {
    return handleJson<TComplete>(res)
  }

  const reader = res.body?.getReader()
  if (!reader) {
    throw new Error("Streaming response body unavailable")
  }

  const decoder = new TextDecoder()
  let buffer = ""
  let finalResult: TComplete | null = null

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const lines = buffer.split("\n")
    buffer = lines.pop() ?? ""

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line.startsWith("data: ")) continue
      const event = JSON.parse(line.slice(6)) as StreamEvent<TComplete>
      onEvent(event)
      if (event.type === "error") {
        throw new Error(event.message || "Streaming request failed")
      }
      if (event.type === "complete" && event.data !== undefined) {
        finalResult = event.data
      }
    }
  }

  if (!finalResult) {
    throw new Error("Stream ended before completion")
  }
  return finalResult
}

export async function fetchHealth(): Promise<HealthStatus> {
  const res = await fetch("/api/health")
  return handleJson<HealthStatus>(res)
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const res = await fetch("/api/projects")
  return handleJson<ProjectSummary[]>(res)
}

export async function getProject(projectId: string): Promise<ProjectWorkspaceResponse> {
  const res = await fetch(`/api/projects/${projectId}`)
  return handleJson<ProjectWorkspaceResponse>(res)
}

export async function getProjectVersion(
  projectId: string,
  versionNum: number
): Promise<ProjectWorkspaceResponse> {
  const res = await fetch(`/api/projects/${projectId}/versions/${versionNum}`)
  return handleJson<ProjectWorkspaceResponse>(res)
}

export async function renameProject(
  projectId: string,
  title: string
): Promise<ProjectSummary> {
  const res = await fetch(`/api/projects/${projectId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  })
  return handleJson<ProjectSummary>(res)
}

export async function deleteProject(projectId: string): Promise<void> {
  const res = await fetch(`/api/projects/${projectId}`, {
    method: "DELETE",
  })
  if (!res.ok) {
    let detail = `Delete failed (${res.status})`
    try {
      const body = await res.json()
      if (body?.detail) detail = String(body.detail)
    } catch {
      // ignore
    }
    throw new Error(detail)
  }
}

export async function generateProjectStream(
  payload: {
    prompt: string
    scale_overrides?: ScaleMetrics | null
    model?: string | null
  },
  onEvent: (event: StreamEvent<ProjectWorkspaceResponse>) => void,
  signal?: AbortSignal
): Promise<ProjectWorkspaceResponse> {
  const res = await fetch("/api/projects/generate/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  })
  return consumeSseStream<ProjectWorkspaceResponse>(res, onEvent)
}

export async function regenerateProjectStream(
  projectId: string,
  payload: {
    prompt: string
    scale_overrides?: ScaleMetrics | null
    base_version_num?: number
    model?: string | null
  },
  onEvent: (event: StreamEvent<ProjectWorkspaceResponse>) => void,
  signal?: AbortSignal
): Promise<ProjectWorkspaceResponse> {
  const res = await fetch(`/api/projects/${projectId}/regenerate/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  })
  return consumeSseStream<ProjectWorkspaceResponse>(res, onEvent)
}

export async function matchProjects(prompt: string): Promise<ProjectMatch[]> {
  const res = await fetch("/api/projects/match", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt }),
  })
  return handleJson<ProjectMatch[]>(res)
}

export async function mergeProjects(payload: {
  target_project_id: string
  source_project_ids: string[]
  new_title?: string | null
}): Promise<ProjectWorkspaceResponse> {
  const res = await fetch("/api/projects/merge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  return handleJson<ProjectWorkspaceResponse>(res)
}

export async function refineProject(
  projectId: string,
  payload: { query: string; base_version_num?: number; model?: string | null }
): Promise<RefineResponse> {
  const res = await fetch(`/api/projects/${projectId}/refine`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  return handleJson<RefineResponse>(res)
}

export async function refineProjectStream(
  projectId: string,
  payload: {
    query: string
    base_version_num?: number
    propose?: boolean
    model?: string | null
  },
  onEvent: (event: StreamEvent<RefineStreamResult>) => void,
  signal?: AbortSignal
): Promise<RefineStreamResult> {
  const res = await fetch(`/api/projects/${projectId}/refine/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  })
  return consumeSseStream<RefineStreamResult>(res, onEvent)
}

export async function planProjectScaleStream(
  projectId: string,
  payload: {
    multiplier?: number
    target_dau?: number
    base_version_num?: number
    propose?: boolean
    model?: string | null
  },
  onEvent: (event: StreamEvent<ScalePlanStreamResult>) => void,
  signal?: AbortSignal
): Promise<ScalePlanStreamResult> {
  const res = await fetch(`/api/projects/${projectId}/plan-scale/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  })
  return consumeSseStream<ScalePlanStreamResult>(res, onEvent)
}

export async function acceptProposal(
  projectId: string,
  payload: {
    base_version_num?: number
    user_prompt: string
    change_summary: string
    spec: ArchSpecData
  }
): Promise<ProjectWorkspaceResponse> {
  const res = await fetch(`/api/projects/${projectId}/accept-proposal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  return handleJson<ProjectWorkspaceResponse>(res)
}

export async function directEditProject(
  projectId: string,
  payload: {
    base_version_num?: number
    change_summary?: string
    operations?: MutationBatch
    spec?: ArchSpecData
  }
): Promise<ProjectWorkspaceResponse> {
  const res = await fetch(`/api/projects/${projectId}/direct-edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  return handleJson<ProjectWorkspaceResponse>(res)
}

export async function restoreProjectVersion(
  projectId: string,
  versionNum: number
): Promise<ProjectWorkspaceResponse> {
  const res = await fetch(`/api/projects/${projectId}/restore`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version_num: versionNum }),
  })
  return handleJson<ProjectWorkspaceResponse>(res)
}

export async function diffProjectVersions(
  projectId: string,
  fromV: number,
  toV: number
): Promise<VersionDiffResponse> {
  const res = await fetch(`/api/projects/${projectId}/diff?from_v=${fromV}&to_v=${toV}`)
  return handleJson<VersionDiffResponse>(res)
}

export async function updateAssumptions(
  projectId: string,
  payload: {
    dau?: number
    operations?: OperationSpec[]
    retention_years?: number
    p99_latency_ms?: number
    availability_sla?: string
    base_version_num?: number
  }
): Promise<ProjectWorkspaceResponse> {
  const res = await fetch(`/api/projects/${projectId}/assumptions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  return handleJson<ProjectWorkspaceResponse>(res)
}

export async function repairMermaid(
  code: string,
  error: string,
  model?: string | null
): Promise<string> {
  const res = await fetch("/api/mermaid/repair", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, error, model }),
  })
  const data = await handleJson<{ repaired_code: string }>(res)
  return data.repaired_code
}
