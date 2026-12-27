import * as React from "react"
import { useNavigate } from "react-router-dom"

import { isRunActive, isRunRecoverable } from "@/components/projects/ProjectCard"
import { useShell } from "@/components/shell/ShellContext"
import { useToast } from "@/components/ToastProvider"
import {
  cancelBackgroundRun,
  deleteProject,
  listProjects,
  mergeProjects,
  renameProject,
  retryBackgroundRun,
} from "@/lib/api"
import type { ProjectSummary } from "@/types/arch"

export type StatusFilter = "all" | "active" | "ready" | "failed"

export function useProjectsController() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const { setRecentProjects } = useShell()

  const [projects, setProjects] = React.useState<ProjectSummary[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState("")
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("all")
  const [selectedIds, setSelectedIds] = React.useState<string[]>([])
  const [mergeOpen, setMergeOpen] = React.useState(false)
  const [mergeTargetId, setMergeTargetId] = React.useState("")
  const [mergeTitle, setMergeTitle] = React.useState("")
  const [renaming, setRenaming] = React.useState<ProjectSummary | null>(null)
  const [deleting, setDeleting] = React.useState<ProjectSummary | null>(null)
  const [actionBusy, setActionBusy] = React.useState(false)

  const load = React.useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true)
        setError(null)
      }
      try {
        const data = await listProjects()
        setProjects(data)
        setRecentProjects(data)
      } catch (err) {
        if (!silent) setError(err instanceof Error ? err.message : "Failed to load projects")
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [setRecentProjects]
  )

  React.useEffect(() => {
    void load(false)
  }, [load])

  const hasActiveRuns = React.useMemo(
    () => projects.some((p) => isRunActive(p.status) || isRunActive(p.latest_run?.status)),
    [projects]
  )

  React.useEffect(() => {
    if (!hasActiveRuns) return
    const timer = window.setInterval(() => void load(true), 2000)
    return () => window.clearInterval(timer)
  }, [hasActiveRuns, load])

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return projects.filter((p) => {
      const eff = p.latest_run && isRunActive(p.latest_run.status) ? p.latest_run.status : (p.status ?? "ready")
      if (statusFilter === "active" && !isRunActive(eff)) return false
      if (statusFilter === "ready" && eff !== "ready") return false
      if (statusFilter === "failed" && !isRunRecoverable(eff)) return false
      if (!q) return true
      return p.title.toLowerCase().includes(q) || p.prompt_excerpt.toLowerCase().includes(q)
    })
  }, [projects, search, statusFilter])

  const toggleSelected = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]))

  const openMergeDialog = () => {
    if (selectedIds.length < 2) return
    const first = projects.find((p) => p.id === selectedIds[0])
    setMergeTargetId(selectedIds[0])
    setMergeTitle(first?.title ?? "")
    setMergeOpen(true)
  }

  const handleConfirmMerge = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!mergeTargetId || selectedIds.length < 2) return
    setActionBusy(true)
    try {
      await mergeProjects({
        target_project_id: mergeTargetId,
        source_project_ids: selectedIds.filter((i) => i !== mergeTargetId),
        new_title: mergeTitle.trim() || undefined,
      })
      setMergeOpen(false)
      setSelectedIds([])
      showToast("Projects merged")
      await load(false)
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Merge failed", "error")
    } finally {
      setActionBusy(false)
    }
  }

  const handleRenameSubmit = async (nextTitle: string) => {
    if (!renaming) return
    setActionBusy(true)
    try {
      const updated = await renameProject(renaming.id, nextTitle)
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      setRecentProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      setRenaming(null)
      showToast("Project renamed")
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Rename failed", "error")
    } finally {
      setActionBusy(false)
    }
  }

  const handleDeleteConfirm = async () => {
    if (!deleting) return
    setActionBusy(true)
    try {
      await deleteProject(deleting.id)
      setProjects((prev) => prev.filter((p) => p.id !== deleting.id))
      setRecentProjects((prev) => prev.filter((p) => p.id !== deleting.id))
      setSelectedIds((prev) => prev.filter((id) => id !== deleting.id))
      setDeleting(null)
      showToast("Project deleted")
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed", "error")
    } finally {
      setActionBusy(false)
    }
  }

  const handleCancelRun = async (runId: string) => {
    setActionBusy(true)
    try {
      await cancelBackgroundRun(runId)
      showToast("Run cancelled")
      await load(true)
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Cancel failed", "error")
    } finally {
      setActionBusy(false)
    }
  }

  const handleRetryRun = async (project: ProjectSummary) => {
    if (!project.latest_run) return
    setActionBusy(true)
    try {
      await retryBackgroundRun(project.latest_run.id)
      showToast("Retrying failed stage")
      navigate(`/projects/${project.id}`)
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Retry failed", "error")
    } finally {
      setActionBusy(false)
    }
  }

  return {
    projects,
    filtered,
    loading,
    error,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    selectedIds,
    mergeOpen,
    setMergeOpen,
    mergeTargetId,
    setMergeTargetId,
    mergeTitle,
    setMergeTitle,
    renaming,
    setRenaming,
    deleting,
    setDeleting,
    actionBusy,
    load,
    toggleSelected,
    openMergeDialog,
    handleConfirmMerge,
    handleRenameSubmit,
    handleDeleteConfirm,
    handleCancelRun,
    handleRetryRun,
  }
}
