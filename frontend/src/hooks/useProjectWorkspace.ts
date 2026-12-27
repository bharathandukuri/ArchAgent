import * as React from "react"

import { getProject, getProjectVersion } from "@/lib/api"
import type { ProjectWorkspaceResponse } from "@/types/arch"

export function useProjectWorkspace(projectId: string | undefined, versionParam: string | null) {
  const [workspace, setWorkspaceState] = React.useState<ProjectWorkspaceResponse | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const loadedVersionRef = React.useRef<{ projectId: string; versionNum: number } | null>(null)

  const setWorkspace = React.useCallback(
    (
      updater:
        | ProjectWorkspaceResponse
        | null
        | ((prev: ProjectWorkspaceResponse | null) => ProjectWorkspaceResponse | null)
    ) => {
      setWorkspaceState((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater
        if (next && next.version) {
          loadedVersionRef.current = {
            projectId: next.project.id,
            versionNum: next.version.version_num,
          }
        }
        return next
      })
    },
    []
  )

  const load = React.useCallback(
    async (force = false) => {
      if (!projectId) return
      const parsedVersion = versionParam ? Number(versionParam) : NaN
      if (
        !force &&
        Number.isInteger(parsedVersion) &&
        loadedVersionRef.current?.projectId === projectId &&
        loadedVersionRef.current?.versionNum === parsedVersion
      ) {
        return
      }
      setLoading(true)
      setError(null)
      try {
        const data =
          Number.isInteger(parsedVersion) && parsedVersion > 0
            ? await getProjectVersion(projectId, parsedVersion)
            : await getProject(projectId)
        loadedVersionRef.current = data.version
          ? {
              projectId: data.project.id,
              versionNum: data.version.version_num,
            }
          : null
        setWorkspaceState(data)
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load project")
      } finally {
        setLoading(false)
      }
    },
    [projectId, versionParam]
  )

  React.useEffect(() => {
    void load(false)
  }, [load])

  const reload = React.useCallback(() => load(true), [load])

  return { workspace, setWorkspace, loading, error, reload }
}
