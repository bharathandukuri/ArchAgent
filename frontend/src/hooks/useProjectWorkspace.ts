import * as React from "react"

import { getProject, getProjectVersion } from "@/lib/api"
import type { ProjectWorkspaceResponse } from "@/types/arch"

export function useProjectWorkspace(projectId: string | undefined, versionParam: string | null) {
  const [workspace, setWorkspace] = React.useState<ProjectWorkspaceResponse | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    if (!projectId) return
    setLoading(true)
    setError(null)
    try {
      const parsedVersion = versionParam ? Number(versionParam) : NaN
      const data =
        Number.isInteger(parsedVersion) && parsedVersion > 0
          ? await getProjectVersion(projectId, parsedVersion)
          : await getProject(projectId)
      setWorkspace(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load project")
    } finally {
      setLoading(false)
    }
  }, [projectId, versionParam])

  React.useEffect(() => {
    void load()
  }, [load])

  return { workspace, setWorkspace, loading, error, reload: load }
}
