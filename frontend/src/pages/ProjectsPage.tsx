import * as React from "react"
import {
  GitMerge,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react"
import { Link, useNavigate } from "react-router-dom"

import {
  DeleteProjectDialog,
  RenameProjectDialog,
} from "@/components/ProjectActionDialogs"
import { useToast } from "@/components/ToastProvider"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import {
  cancelBackgroundRun,
  deleteProject,
  listProjects,
  mergeProjects,
  renameProject,
  retryBackgroundRun,
} from "@/lib/api"
import { EXAMPLE_PROMPTS } from "@/lib/presets"
import type { ProjectStatus, ProjectSummary } from "@/types/arch"

type StatusFilter = "all" | "active" | "ready" | "failed"

function isRunActive(status?: ProjectStatus): boolean {
  return status === "queued" || status === "generating"
}

function isRunRecoverable(status?: ProjectStatus): boolean {
  return status === "failed" || status === "interrupted" || status === "cancelled"
}

export function ProjectsPage() {
  const navigate = useNavigate()
  const { showToast } = useToast()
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

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true)
      setError(null)
    }
    try {
      const data = await listProjects()
      setProjects(data)
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : "Failed to load projects")
      }
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    void load(false)
  }, [load])

  const hasActiveRuns = React.useMemo(
    () =>
      projects.some(
        (p) => isRunActive(p.status) || isRunActive(p.latest_run?.status)
      ),
    [projects]
  )

  React.useEffect(() => {
    if (!hasActiveRuns) return
    const timer = window.setInterval(() => {
      void load(true)
    }, 2000)
    return () => window.clearInterval(timer)
  }, [hasActiveRuns, load])

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return projects.filter((p) => {
      const effStatus = p.latest_run && isRunActive(p.latest_run.status)
        ? p.latest_run.status
        : (p.status ?? "ready")

      if (statusFilter === "active" && !isRunActive(effStatus)) return false
      if (statusFilter === "ready" && effStatus !== "ready") return false
      if (statusFilter === "failed" && !isRunRecoverable(effStatus)) return false

      if (!q) return true
      return (
        p.title.toLowerCase().includes(q) ||
        p.prompt_excerpt.toLowerCase().includes(q)
      )
    })
  }, [projects, search, statusFilter])

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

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
    const sources = selectedIds.filter((id) => id !== mergeTargetId)
    setActionBusy(true)
    try {
      await mergeProjects({
        target_project_id: mergeTargetId,
        source_project_ids: sources,
        new_title: mergeTitle.trim() || null,
      })
      setMergeOpen(false)
      setSelectedIds([])
      showToast("Projects merged")
      await load(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Merge failed")
    } finally {
      setActionBusy(false)
    }
  }

  const handleRename = async (nextTitle: string) => {
    if (!renaming) return
    setActionBusy(true)
    try {
      const updated = await renameProject(renaming.id, nextTitle)
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      setRenaming(null)
      showToast("Project renamed")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rename failed")
    } finally {
      setActionBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!deleting) return
    setActionBusy(true)
    try {
      await deleteProject(deleting.id)
      setProjects((prev) => prev.filter((p) => p.id !== deleting.id))
      setSelectedIds((prev) => prev.filter((id) => id !== deleting.id))
      setDeleting(null)
      showToast("Project deleted")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed")
    } finally {
      setActionBusy(false)
    }
  }

  const handleCancelRun = async (runId: string) => {
    try {
      await cancelBackgroundRun(runId)
      showToast("Run cancelled")
      await load(true)
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Cancel failed", "default")
    }
  }

  const handleRetryRun = async (runId: string, projectId: string) => {
    try {
      await retryBackgroundRun(runId)
      showToast("Retrying run from failed agent")
      navigate(`/projects/${projectId}`)
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Retry failed", "default")
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Architecture Projects</h1>
          <p className="text-sm text-muted-foreground">
            One application per project. Background agent runs continue even if you leave.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length >= 2 ? (
            <Button type="button" size="sm" variant="secondary" onClick={openMergeDialog}>
              <GitMerge className="size-3.5" />
              Merge Selected ({selectedIds.length})
            </Button>
          ) : null}

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search projects"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects..."
              className="pl-8"
            />
          </div>
        </div>
      </div>

      {/* Status Filter Strip */}
      {projects.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
          {(
            [
              { key: "all", label: "All" },
              { key: "active", label: "Active" },
              { key: "ready", label: "Ready" },
              { key: "failed", label: "Failed / Interrupted" },
            ] as const
          ).map((f) => (
            <Button
              key={f.key}
              type="button"
              size="xs"
              variant={statusFilter === f.key ? "default" : "outline"}
              onClick={() => setStatusFilter(f.key)}
            >
              {f.label}
            </Button>
          ))}
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          <span>{error}</span>
          <Button type="button" size="xs" variant="outline" onClick={() => void load(false)}>
            Retry
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-xl border bg-muted/40" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <Empty className="border bg-card p-8">
          <EmptyHeader>
            <EmptyTitle>Start your first architecture</EmptyTitle>
            <EmptyDescription>
              No projects yet. Pick one of these example prompts or describe your own system.
            </EmptyDescription>
          </EmptyHeader>

          <EmptyContent className="w-full max-w-2xl">
            <div className="grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-3">
              {EXAMPLE_PROMPTS.map((ex) => (
                <button
                  key={ex.title}
                  type="button"
                  onClick={() => navigate("/new", { state: { prompt: ex.prompt } })}
                  className="flex flex-col justify-between rounded-lg border bg-background p-3.5 text-left transition-colors hover:border-primary hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-sm font-medium">
                      <Sparkles className="size-3.5 text-primary" />
                      {ex.title}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{ex.description}</p>
                  </div>
                  <span className="mt-3 text-xs font-medium text-primary">Use prompt →</span>
                </button>
              ))}
            </div>

            <Button type="button" onClick={() => navigate("/new")}>
              <Plus className="size-4" />
              New Project
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Link
            to="/new"
            className="flex min-h-[172px] flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 p-6 text-center transition-colors hover:border-primary hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Plus className="size-5" />
            </div>
            <span className="text-sm font-semibold">New project</span>
            <span className="mt-1 text-xs text-muted-foreground">
              Generate HLD, ERD, Sequence &amp; API spec
            </span>
          </Link>

          {filtered.map((project) => {
            const isSelected = selectedIds.includes(project.id)
            const run = project.latest_run
            const effStatus: ProjectStatus =
              run && isRunActive(run.status) ? run.status : (project.status ?? "ready")
            const active = isRunActive(effStatus)
            const recoverable = run && isRunRecoverable(run.status)

            return (
              <Card
                key={project.id}
                className={`flex flex-col justify-between ${isSelected ? "ring-2 ring-primary" : ""}`}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      <input
                        type="checkbox"
                        aria-label={`Select ${project.title} for merge`}
                        checked={isSelected}
                        onChange={() => toggleSelected(project.id)}
                        className="mt-1 size-3.5 shrink-0"
                      />
                      <Link
                        to={`/projects/${project.id}`}
                        className="min-w-0 font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-ring rounded"
                      >
                        <CardTitle className="truncate text-base">{project.title}</CardTitle>
                      </Link>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Badge
                        variant={
                          isRunRecoverable(effStatus)
                            ? "destructive"
                            : active
                              ? "default"
                              : "secondary"
                        }
                        className="capitalize text-[10px]"
                      >
                        {effStatus}
                      </Badge>
                      {project.latest_version_num > 0 ? (
                        <Badge variant="outline">v{project.latest_version_num}</Badge>
                      ) : null}
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="flex flex-1 flex-col justify-between gap-3">
                  <p className="line-clamp-2 text-xs text-muted-foreground">
                    {project.prompt_excerpt || "No prompt summary"}
                  </p>

                  {active && run ? (
                    <div className="space-y-1.5 rounded-md border bg-muted/20 p-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="flex items-center gap-1.5 font-medium">
                          <LoaderCircle className="size-3 animate-spin text-primary" />
                          {run.current_agent || "Queued"}
                        </span>
                        <span className="font-mono text-muted-foreground">{run.progress}%</span>
                      </div>
                      <Progress value={run.progress} className="h-1.5" />
                    </div>
                  ) : null}

                  {recoverable && run ? (
                    <div className="space-y-1 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive">
                      <span className="font-medium">
                        {run.status}
                        {run.failed_agent ? ` at ${run.failed_agent}` : ""}
                      </span>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
                    <span>{new Date(project.updated_at).toLocaleDateString()}</span>
                    <div className="flex items-center gap-1">
                      {active && run ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="destructive"
                          onClick={() => void handleCancelRun(run.id)}
                        >
                          <Square className="size-3" />
                          Cancel
                        </Button>
                      ) : null}
                      {recoverable && run ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="default"
                          onClick={() => void handleRetryRun(run.id, project.id)}
                        >
                          <RefreshCw className="size-3" />
                          Retry
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`Rename ${project.title}`}
                        onClick={() => setRenaming(project)}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`Delete ${project.title}`}
                        onClick={() => setDeleting(project)}
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => navigate(`/projects/${project.id}`)}
                      >
                        Open
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )
          })}

          {filtered.length === 0 ? (
            <div className="col-span-full rounded-lg border p-6 text-center text-sm text-muted-foreground">
              No projects match current search or status filter.
            </div>
          ) : null}
        </div>
      )}

      <Dialog open={mergeOpen} onOpenChange={setMergeOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Merge {selectedIds.length} Projects</DialogTitle>
            <DialogDescription>
              All versions will be ordered chronologically, renumbered cleanly with parent links
              preserved, and moved into the target project in a single transaction.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleConfirmMerge(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="merge-target">Target Project (kept)</Label>
              <select
                id="merge-target"
                value={mergeTargetId}
                onChange={(e) => setMergeTargetId(e.target.value)}
                className="h-9 w-full rounded-md border bg-background px-3 text-xs"
              >
                {selectedIds.map((id) => {
                  const p = projects.find((item) => item.id === id)
                  return (
                    <option key={id} value={id}>
                      {p?.title ?? id} (v{p?.latest_version_num ?? 0})
                    </option>
                  )
                })}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="merge-title">Merged Project Title</Label>
              <Input
                id="merge-title"
                value={mergeTitle}
                onChange={(e) => setMergeTitle(e.target.value)}
                placeholder="Merged title"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setMergeOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={actionBusy}>
                {actionBusy ? "Merging..." : "Confirm Merge"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <RenameProjectDialog
        open={renaming !== null}
        initialTitle={renaming?.title ?? ""}
        busy={actionBusy}
        onOpenChange={(open) => {
          if (!open) setRenaming(null)
        }}
        onSubmit={handleRename}
      />

      <DeleteProjectDialog
        open={deleting !== null}
        projectTitle={deleting?.title ?? ""}
        busy={actionBusy}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        onConfirm={handleDelete}
      />
    </div>
  )
}
