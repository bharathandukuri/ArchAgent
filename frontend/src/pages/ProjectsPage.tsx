import * as React from "react"
import { GitMerge, Pencil, Plus, Search, Sparkles, Trash2 } from "lucide-react"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { deleteProject, listProjects, mergeProjects, renameProject } from "@/lib/api"
import { EXAMPLE_PROMPTS } from "@/lib/presets"
import type { ProjectSummary } from "@/types/arch"

export function ProjectsPage() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [projects, setProjects] = React.useState<ProjectSummary[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState("")

  const [selectedIds, setSelectedIds] = React.useState<string[]>([])
  const [mergeOpen, setMergeOpen] = React.useState(false)
  const [mergeTargetId, setMergeTargetId] = React.useState("")
  const [mergeTitle, setMergeTitle] = React.useState("")

  const [renaming, setRenaming] = React.useState<ProjectSummary | null>(null)
  const [deleting, setDeleting] = React.useState<ProjectSummary | null>(null)
  const [actionBusy, setActionBusy] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await listProjects()
      setProjects(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load projects")
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    void load()
  }, [load])

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return projects
    return projects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.prompt_excerpt.toLowerCase().includes(q)
    )
  }, [projects, search])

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
      await load()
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Architecture Projects</h1>
          <p className="text-sm text-muted-foreground">
            One application per project. All redesigns, scale plans, and edits live as versions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length >= 2 ? (
            <Button type="button" size="sm" variant="secondary" onClick={openMergeDialog}>
              <GitMerge className="size-3.5" />
              Merge Selected ({selectedIds.length})
            </Button>
          ) : null}

          <div className="relative w-full sm:w-72">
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

      {error ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          <span>{error}</span>
          <Button type="button" size="xs" variant="outline" onClick={() => void load()}>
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
        <Card className="p-6">
          <div className="mx-auto max-w-2xl space-y-5 text-center">
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold">Start your first architecture</h2>
              <p className="text-sm text-muted-foreground">
                No projects yet. Pick one of these example prompts or start from scratch.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 text-left sm:grid-cols-3">
              {EXAMPLE_PROMPTS.map((ex) => (
                <button
                  key={ex.title}
                  type="button"
                  onClick={() => navigate("/new", { state: { prompt: ex.prompt } })}
                  className="flex flex-col justify-between rounded-lg border bg-card p-3.5 text-left transition-colors hover:border-primary hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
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

            <Link to="/new">
              <Button type="button">
                <Plus className="size-4" />
                New Project
              </Button>
            </Link>
          </div>
        </Card>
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
                    <Badge variant="secondary">v{project.latest_version_num}</Badge>
                  </div>
                </CardHeader>

                <CardContent className="flex flex-1 flex-col justify-between gap-4">
                  <p className="line-clamp-3 text-xs text-muted-foreground">
                    {project.prompt_excerpt || "No prompt summary"}
                  </p>

                  <div className="flex items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
                    <span>{new Date(project.updated_at).toLocaleDateString()}</span>
                    <div className="flex items-center gap-1">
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
                      <Link to={`/projects/${project.id}`}>
                        <Button type="button" size="xs" variant="outline">
                          Open
                        </Button>
                      </Link>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )
          })}

          {filtered.length === 0 ? (
            <div className="col-span-full rounded-lg border p-6 text-center text-sm text-muted-foreground">
              No projects match &ldquo;{search}&rdquo;.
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
                      {p?.title ?? id} (v{p?.latest_version_num ?? 1})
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
