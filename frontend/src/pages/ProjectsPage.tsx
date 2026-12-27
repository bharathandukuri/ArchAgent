import * as React from "react"
import { Pencil, Plus, Search, Sparkles, Trash2 } from "lucide-react"
import { Link, useNavigate } from "react-router-dom"

import {
  DeleteProjectDialog,
  RenameProjectDialog,
} from "@/components/ProjectActionDialogs"
import { useToast } from "@/components/ToastProvider"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { deleteProject, listProjects, renameProject } from "@/lib/api"
import { EXAMPLE_PROMPTS } from "@/lib/presets"
import type { ProjectSummary } from "@/types/arch"

export function ProjectsPage() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [projects, setProjects] = React.useState<ProjectSummary[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState("")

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
            Create, refine, and inspect versioned software architecture specs.
          </p>
        </div>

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

          {filtered.map((project) => (
            <Card key={project.id} className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    to={`/projects/${project.id}`}
                    className="font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-ring rounded"
                  >
                    <CardTitle className="text-base">{project.title}</CardTitle>
                  </Link>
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
          ))}

          {filtered.length === 0 ? (
            <div className="col-span-full rounded-lg border p-6 text-center text-sm text-muted-foreground">
              No projects match &ldquo;{search}&rdquo;.
            </div>
          ) : null}
        </div>
      )}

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
