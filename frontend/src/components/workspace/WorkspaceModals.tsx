import { DeleteProjectDialog, RenameProjectDialog } from "@/components/ProjectActionDialogs"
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
import { DirectEditDialogs, type DirectEditTarget } from "@/components/workspace/DirectEditDialogs"
import { VersionTimelineDrawer } from "@/components/workspace/VersionTimelineDrawer"
import type {
  MutationBatch,
  ProjectWorkspaceResponse,
  VersionDiffResponse,
} from "@/types/arch"

export function WorkspaceModals({
  workspace,
  vNum,
  directTarget,
  directSaving,
  directError,
  onCloseDirect,
  onSaveDirect,
  onAskAi,
  historyOpen,
  onHistoryOpenChange,
  historyBusy,
  diffResult,
  onSelectVersion,
  onRestoreVersion,
  onCompareVersions,
  renameOpen,
  onRenameOpenChange,
  deleteOpen,
  onDeleteOpenChange,
  projectBusy,
  onRename,
  onDelete,
  blockerState,
  onBlockerStay,
  onBlockerLeave,
}: {
  workspace: ProjectWorkspaceResponse
  vNum: number
  directTarget: DirectEditTarget
  directSaving: boolean
  directError: string | null
  onCloseDirect: () => void
  onSaveDirect: (batch: MutationBatch) => Promise<void>
  onAskAi: (prompt: string) => void
  historyOpen: boolean
  onHistoryOpenChange: (open: boolean) => void
  historyBusy: boolean
  diffResult: VersionDiffResponse | null
  onSelectVersion: (num: number) => void
  onRestoreVersion: (num: number) => Promise<void>
  onCompareVersions: (fromV: number, toV: number) => Promise<void>
  renameOpen: boolean
  onRenameOpenChange: (open: boolean) => void
  deleteOpen: boolean
  onDeleteOpenChange: (open: boolean) => void
  projectBusy: boolean
  onRename: (nextTitle: string) => Promise<void>
  onDelete: () => Promise<void>
  blockerState: string
  onBlockerStay: () => void
  onBlockerLeave: () => void
}) {
  return (
    <>
      <DirectEditDialogs
        target={directTarget}
        saving={directSaving}
        error={directError}
        onClose={onCloseDirect}
        onSave={onSaveDirect}
        onAskAi={onAskAi}
      />
      <VersionTimelineDrawer
        open={historyOpen}
        onOpenChange={onHistoryOpenChange}
        versions={workspace.versions}
        activeVersionNum={vNum}
        busy={historyBusy}
        diffResult={diffResult}
        onSelectVersion={onSelectVersion}
        onRestoreVersion={onRestoreVersion}
        onCompareVersions={onCompareVersions}
      />
      <RenameProjectDialog
        open={renameOpen}
        onOpenChange={onRenameOpenChange}
        initialTitle={workspace.project.title}
        busy={projectBusy}
        onSubmit={onRename}
      />
      <DeleteProjectDialog
        open={deleteOpen}
        onOpenChange={onDeleteOpenChange}
        projectTitle={workspace.project.title}
        busy={projectBusy}
        onConfirm={onDelete}
      />
      <AlertDialog open={blockerState === "blocked"} onOpenChange={(open) => !open && onBlockerStay()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved document edits?</AlertDialogTitle>
            <AlertDialogDescription>
              Your local edits in the Design Doc editor are not saved to the server. Leaving now
              will discard them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onBlockerLeave}>
              Leave &amp; Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
