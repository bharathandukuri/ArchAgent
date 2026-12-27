import * as React from "react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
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
import type { ProjectSummary } from "@/types/arch"

export function RenameProjectDialog({
  open,
  initialTitle,
  busy,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  initialTitle: string
  busy: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (nextTitle: string) => Promise<void>
}) {
  const [title, setTitle] = React.useState(initialTitle)

  React.useEffect(() => {
    if (open) setTitle(initialTitle)
  }, [open, initialTitle])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rename Project</DialogTitle>
          <DialogDescription>Update the display title for this project.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (title.trim() && !busy) void onSubmit(title.trim())
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="rename-project-title">Project Title</Label>
            <Input
              id="rename-project-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Enter project title"
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !title.trim()}>
              {busy ? "Saving..." : "Save Title"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function DeleteProjectDialog({
  open,
  projectTitle,
  busy,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  projectTitle: string
  busy: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<void>
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete Project</AlertDialogTitle>
          <AlertDialogDescription>
            Delete <strong>{projectTitle}</strong> and all of its saved versions? This action cannot
            be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={() => void onConfirm()}
          >
            {busy ? "Deleting..." : "Confirm Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function MergeProjectsDialog({
  open,
  selectedProjects,
  targetId,
  title,
  busy,
  onOpenChange,
  onTargetChange,
  onTitleChange,
  onConfirm,
}: {
  open: boolean
  selectedProjects: ProjectSummary[]
  targetId: string
  title: string
  busy: boolean
  onOpenChange: (open: boolean) => void
  onTargetChange: (id: string) => void
  onTitleChange: (nextTitle: string) => void
  onConfirm: (e: React.FormEvent) => Promise<void>
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Merge {selectedProjects.length} Projects</AlertDialogTitle>
          <AlertDialogDescription>
            Combine selected projects into one chronological timeline in a single transaction.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form onSubmit={(e) => void onConfirm(e)} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Primary Project</Label>
            <div className="space-y-1.5">
              {selectedProjects.map((p) => (
                <label
                  key={p.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs hover:bg-muted/40"
                >
                  <input
                    type="radio"
                    name="merge-target"
                    checked={targetId === p.id}
                    onChange={() => {
                      onTargetChange(p.id)
                      onTitleChange(p.title)
                    }}
                  />
                  <span className="font-medium">{p.title}</span>
                  <span className="ml-auto font-mono text-muted-foreground">
                    v{p.latest_version_num}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="merge-title">Merged Project Title</Label>
            <Input
              id="merge-title"
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
            />
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction type="submit" disabled={busy}>
              {busy ? "Merging..." : "Confirm Merge"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  )
}
