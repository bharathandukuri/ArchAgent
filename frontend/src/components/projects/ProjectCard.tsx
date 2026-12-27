import {
  GitMergeIcon,
  LoaderCircleIcon,
  MoreVerticalIcon,
  PencilIcon,
  RefreshCwIcon,
  SquareIcon,
  Trash2Icon,
} from "lucide-react"
import { Link } from "react-router-dom"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Progress } from "@/components/ui/progress"
import type { ProjectStatus, ProjectSummary } from "@/types/arch"

export function isRunActive(status?: ProjectStatus): boolean {
  return status === "queued" || status === "generating"
}

export function isRunRecoverable(status?: ProjectStatus): boolean {
  return status === "failed" || status === "interrupted" || status === "cancelled"
}

function statusBadgeVariant(status?: ProjectStatus): "default" | "secondary" | "destructive" | "outline" {
  if (status === "failed" || status === "interrupted") return "destructive"
  if (status === "generating" || status === "queued") return "default"
  if (status === "cancelled") return "outline"
  return "secondary"
}

export function ProjectCard({
  project,
  selectedForMerge,
  selectedCount,
  actionBusy,
  onToggleSelect,
  onRename,
  onDelete,
  onOpenMerge,
  onCancelRun,
  onRetryRun,
}: {
  project: ProjectSummary
  selectedForMerge: boolean
  selectedCount: number
  actionBusy: boolean
  onToggleSelect: (id: string) => void
  onRename: (project: ProjectSummary) => void
  onDelete: (project: ProjectSummary) => void
  onOpenMerge: (projectId: string) => void
  onCancelRun: (runId: string) => void
  onRetryRun: (project: ProjectSummary) => void
}) {
  const run = project.latest_run
  const effStatus = run && isRunActive(run.status) ? run.status : (project.status ?? "ready")
  const active = isRunActive(effStatus)
  const recoverable = isRunRecoverable(effStatus) && Boolean(run)

  return (
    <Card className="flex min-w-0 flex-col justify-between transition-colors hover:border-primary/40">
      <CardHeader className="min-w-0 space-y-2 overflow-hidden pb-2">
        <div className="flex w-full min-w-0 items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
            <Checkbox
              aria-label={`Select ${project.title} for merge`}
              checked={selectedForMerge}
              onCheckedChange={() => onToggleSelect(project.id)}
              className="shrink-0"
            />
            <CardTitle className="min-w-0 flex-1 truncate text-base leading-snug">
              <Link to={`/projects/${project.id}`} className="block truncate hover:underline">
                {project.title}
              </Link>
            </CardTitle>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Badge variant={statusBadgeVariant(effStatus)} className="capitalize">
              {active ? <LoaderCircleIcon className="size-3 animate-spin" /> : null}
              {effStatus}
            </Badge>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Actions for ${project.title}`}
                  />
                }
              >
                <MoreVerticalIcon className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onRename(project)}>
                  <PencilIcon />
                  Rename {project.title}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onToggleSelect(project.id)}>
                  <GitMergeIcon />
                  {selectedForMerge ? "Unselect for Merge" : "Select for Merge"}
                </DropdownMenuItem>
                {selectedCount >= 2 && selectedForMerge ? (
                  <DropdownMenuItem onClick={() => onOpenMerge(project.id)}>
                    <GitMergeIcon />
                    Merge Selected ({selectedCount})
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => onDelete(project)}>
                  <Trash2Icon />
                  Delete {project.title}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 pb-3">
        <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
          {project.prompt_excerpt}
        </p>
        {active && run ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="truncate">{run.current_agent || "queued"}</span>
              <span className="font-mono">{run.progress}%</span>
            </div>
            <Progress value={run.progress} className="h-1.5" />
          </div>
        ) : null}
        {recoverable && run?.error_message ? (
          <p className="line-clamp-1 text-[11px] text-destructive">{run.error_message}</p>
        ) : null}
      </CardContent>

      <CardFooter className="flex items-center justify-between gap-2 border-t pt-2.5 text-xs text-muted-foreground">
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span>{project.latest_version_num > 0 ? `v${project.latest_version_num}` : "draft"}</span>
          <span>·</span>
          <span>{new Date(project.updated_at).toLocaleDateString()}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {active && run ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={actionBusy}
              onClick={() => onCancelRun(run.id)}
            >
              <SquareIcon className="size-3" />
              Cancel
            </Button>
          ) : null}
          {recoverable && run ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={actionBusy}
              onClick={() => onRetryRun(project)}
            >
              <RefreshCwIcon className="size-3" />
              Retry
            </Button>
          ) : null}
        </div>
      </CardFooter>
    </Card>
  )
}
