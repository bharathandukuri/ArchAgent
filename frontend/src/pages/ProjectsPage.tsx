import * as React from "react"
import { GitMergeIcon, PlusIcon, RefreshCwIcon, SearchIcon, SparklesIcon } from "lucide-react"
import { Link, useNavigate } from "react-router-dom"

import {
  DeleteProjectDialog,
  MergeProjectsDialog,
  RenameProjectDialog,
} from "@/components/ProjectActionDialogs"
import { ProjectCard } from "@/components/projects/ProjectCard"
import { ProjectsSkeletonGrid } from "@/components/projects/ProjectsSkeletonGrid"
import { useShell } from "@/components/shell/ShellContext"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { type StatusFilter, useProjectsController } from "@/hooks/useProjectsController"
import { EXAMPLE_PROMPTS } from "@/lib/presets"

export function ProjectsPage() {
  const navigate = useNavigate()
  const { setBreadcrumbs, setHeaderActions } = useShell()
  const ctrl = useProjectsController()

  React.useEffect(() => {
    setBreadcrumbs([{ label: "Projects" }])
    setHeaderActions(
      <Button size="sm" nativeButton={false} render={<Link to="/new" />}>
        <PlusIcon className="size-3.5" />
        New Project
      </Button>
    )
    return () => setHeaderActions(null)
  }, [setBreadcrumbs, setHeaderActions])

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Architecture Projects</h1>
          <p className="text-xs text-muted-foreground">
            Open an existing design, monitor background runs, or start a new specification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {ctrl.selectedIds.length >= 2 ? (
            <Button type="button" size="sm" variant="secondary" onClick={ctrl.openMergeDialog}>
              <GitMergeIcon className="size-3.5" />
              Merge Selected ({ctrl.selectedIds.length})
            </Button>
          ) : null}
          <div className="relative w-full sm:w-64">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search projects"
              value={ctrl.search}
              onChange={(e) => ctrl.setSearch(e.target.value)}
              placeholder="Search projects..."
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>
      </div>

      <Tabs value={ctrl.statusFilter} onValueChange={(v) => ctrl.setStatusFilter(v as StatusFilter)}>
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="active">Active</TabsTrigger>
          <TabsTrigger value="ready">Ready</TabsTrigger>
          <TabsTrigger value="failed">Failed / Interrupted</TabsTrigger>
        </TabsList>
      </Tabs>

      {ctrl.loading ? <ProjectsSkeletonGrid /> : null}

      {!ctrl.loading && ctrl.error ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          <span>{ctrl.error}</span>
          <Button type="button" size="xs" variant="outline" onClick={() => void ctrl.load(false)}>
            <RefreshCwIcon className="size-3" />
            Retry
          </Button>
        </div>
      ) : null}

      {!ctrl.loading && !ctrl.error && ctrl.projects.length === 0 ? (
        <Empty className="border bg-card/50">
          <EmptyHeader>
            <EmptyTitle>Start your first architecture</EmptyTitle>
            <EmptyDescription>
              Pick an example system prompt below or describe your own requirements.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex flex-row flex-wrap justify-center gap-2">
            {EXAMPLE_PROMPTS.slice(0, 3).map((ex) => (
              <Button
                key={ex.title}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => navigate("/new", { state: { prompt: ex.prompt } })}
              >
                <SparklesIcon className="size-3.5 text-primary" />
                {ex.title}
              </Button>
            ))}
          </EmptyContent>
        </Empty>
      ) : null}

      {!ctrl.loading && !ctrl.error && ctrl.projects.length > 0 && ctrl.filtered.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No matching projects</EmptyTitle>
            <EmptyDescription>Try clearing your search or switching status filters.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}

      {!ctrl.loading && !ctrl.error && ctrl.filtered.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ctrl.filtered.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              selectedForMerge={ctrl.selectedIds.includes(project.id)}
              selectedCount={ctrl.selectedIds.length}
              actionBusy={ctrl.actionBusy}
              onToggleSelect={ctrl.toggleSelected}
              onRename={ctrl.setRenaming}
              onDelete={ctrl.setDeleting}
              onOpenMerge={ctrl.openMergeDialog}
              onCancelRun={(runId) => void ctrl.handleCancelRun(runId)}
              onRetryRun={(p) => void ctrl.handleRetryRun(p)}
            />
          ))}
        </div>
      ) : null}

      <RenameProjectDialog
        open={Boolean(ctrl.renaming)}
        initialTitle={ctrl.renaming?.title ?? ""}
        busy={ctrl.actionBusy}
        onOpenChange={(open) => !open && ctrl.setRenaming(null)}
        onSubmit={ctrl.handleRenameSubmit}
      />
      <DeleteProjectDialog
        open={Boolean(ctrl.deleting)}
        projectTitle={ctrl.deleting?.title ?? ""}
        busy={ctrl.actionBusy}
        onOpenChange={(open) => !open && ctrl.setDeleting(null)}
        onConfirm={ctrl.handleDeleteConfirm}
      />
      <MergeProjectsDialog
        open={ctrl.mergeOpen}
        selectedProjects={ctrl.projects.filter((p) => ctrl.selectedIds.includes(p.id))}
        targetId={ctrl.mergeTargetId}
        title={ctrl.mergeTitle}
        busy={ctrl.actionBusy}
        onOpenChange={ctrl.setMergeOpen}
        onTargetChange={ctrl.setMergeTargetId}
        onTitleChange={ctrl.setMergeTitle}
        onConfirm={ctrl.handleConfirmMerge}
      />
    </div>
  )
}
