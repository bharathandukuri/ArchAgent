import type {
  HealthStatus,
  ProjectSummary,
  ProjectWorkspaceResponse,
  RefineResponse,
  ScaleMetrics,
  StreamProgressEvent,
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

export async function generateProjectStream(
  payload: {
    prompt: string
    scale_overrides?: ScaleMetrics | null
    model?: string | null
  },
  onProgress: (stage: string, message: string) => void
): Promise<ProjectWorkspaceResponse> {
  const res = await fetch("/api/projects/generate/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    return handleJson<ProjectWorkspaceResponse>(res)
  }

  const reader = res.body?.getReader()
  if (!reader) {
    throw new Error("Streaming response body unavailable")
  }

  const decoder = new TextDecoder()
  let buffer = ""
  let finalResult: ProjectWorkspaceResponse | null = null

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const lines = buffer.split("\n")
    buffer = lines.pop() ?? ""

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line.startsWith("data: ")) continue
      const event = JSON.parse(line.slice(6)) as StreamProgressEvent
      if (event.type === "progress" && event.stage && event.message) {
        onProgress(event.stage, event.message)
      } else if (event.type === "error") {
        throw new Error(event.message || "Generation failed")
      } else if (event.type === "complete" && event.data) {
        finalResult = event.data
      }
    }
  }

  if (!finalResult) {
    throw new Error("Generation stream ended before completion")
  }
  return finalResult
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
