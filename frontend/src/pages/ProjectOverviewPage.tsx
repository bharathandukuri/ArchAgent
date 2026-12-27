import * as React from "react"
import { ArrowRight, Pencil, Trash2 } from "lucide-react"
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom"

import {
  DeleteProjectDialog,
  RenameProjectDialog,
} from "@/components/ProjectActionDialogs"
import { ScaleSummaryGrid } from "@/components/ScaleSummaryGrid"
import { useToast } from "@/components/ToastProvider"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useProjectWorkspace } from "@/hooks/useProjectWorkspace"
import { deleteProject, renameProject } from "@/lib/api"
import { PROJECT_OPTIONS } from "@/lib/presets"

export function ProjectOverviewPage() {
  const { id } = useParams<{ id: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { showToast } = useToast()

  const versionParam = searchParams.get("v")
  const { workspace, setWorkspace, loading, error, reload } = useProjectWorkspace(id, versionParam)

  const [renameOpen, setRenameOpen] = React.useState(false)
  const [deleteOpen, setDeleteOpen] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [actionError, setActionError] = React.useState<string | null>(null)

  const handleVersionChange = (nextVersion: string | null) => {
    if (!nextVersion) return
    setSearchParams({ v: nextVersion })
  }

  const handleRename = async (nextTitle: string) => {
    if (!workspace) return
    setBusy(true)
    setActionError(null)
    try {
      const updated = await renameProject(workspace.project.id, nextTitle)
      setWorkspace((prev) => (prev ? { ...prev, project: updated } : prev))
      setRenameOpen(false)
      showToast("Project renamed")
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Rename failed")
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!workspace) return
    setBusy(true)
    setActionError(null)
    try {
      await deleteProject(workspace.project.id)
      showToast("Project deleted")
      navigate("/")
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Delete failed")
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 animate-pulse rounded bg-muted/50" />
        <div className="h-32 animate-pulse rounded-xl border bg-muted/30" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border bg-muted/30" />
          ))}
        </div>
      </div>
    )
  }

  if (error || !workspace) {
    return (
      <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
        <p>{error || "Project not found"}</p>
        <div className="mt-3 flex gap-2">
          <Button type="button" size="xs" variant="outline" onClick={() => void reload()}>
            Retry
          </Button>
          <Link to="/">
            <Button type="button" size="xs" variant="ghost">
              Back to Projects
            </Button>
          </Link>
        </div>
      </div>
    )
  }

  const activeVersionNum = workspace.version.version_num
  const summaryText =
    typeof workspace.version.arch_spec?.summary === "string"
      ? workspace.version.arch_spec.summary
      : workspace.version.user_prompt

  return (
    <div className="space-y-6">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link to="/" className="hover:text-foreground hover:underline">
          Projects
        </Link>
        <span>/</span>
        <span className="font-medium text-foreground">{workspace.project.title}</span>
      </nav>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">{workspace.project.title}</h1>
            <Badge variant="secondary">v{activeVersionNum}</Badge>
          </div>
          <p className="max-w-3xl text-sm text-muted-foreground">{summaryText}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={String(activeVersionNum)} onValueChange={handleVersionChange}>
            <SelectTrigger aria-label="Select version" className="h-8 w-[160px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {workspace.versions.map((v) => (
                <SelectItem key={v.id} value={String(v.version_num)}>
                  v{v.version_num} — {v.change_summary.slice(0, 22)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button type="button" size="sm" variant="outline" onClick={() => setRenameOpen(true)}>
            <Pencil className="size-3.5" />
            Rename
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setDeleteOpen(true)}>
            <Trash2 className="size-3.5 text-destructive" />
            Delete
          </Button>
        </div>
      </div>

      {actionError ? (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive">
          {actionError}
        </div>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Scale Numbers</h2>
        <ScaleSummaryGrid scale={workspace.version.scale_metrics} />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Workspace Views</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PROJECT_OPTIONS.map((opt) => (
            <Link
              key={opt.key}
              to={`/projects/${workspace.project.id}/${opt.key}?v=${activeVersionNum}`}
              className="group focus-visible:outline-2 focus-visible:outline-ring rounded-xl"
            >
              <Card className="h-full transition-colors group-hover:border-primary group-hover:bg-muted/20">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center justify-between text-sm">
                    <span>{opt.label}</span>
                    <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xs text-muted-foreground">{opt.description}</p>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <RenameProjectDialog
        open={renameOpen}
        initialTitle={workspace.project.title}
        busy={busy}
        onOpenChange={setRenameOpen}
        onSubmit={handleRename}
      />

      <DeleteProjectDialog
        open={deleteOpen}
        projectTitle={workspace.project.title}
        busy={busy}
        onOpenChange={setDeleteOpen}
        onConfirm={handleDelete}
      />
    </div>
  )
}
