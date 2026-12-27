import * as React from "react"
import { useNavigate } from "react-router-dom"

import { useShell } from "@/components/shell/ShellContext"
import { Button } from "@/components/ui/button"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { Skeleton } from "@/components/ui/skeleton"
import { WorkspaceChatBody } from "@/components/workspace/WorkspaceChatBody"
import { WorkspaceHeaderActions } from "@/components/workspace/WorkspaceHeaderActions"
import { WorkspaceMainCanvas } from "@/components/workspace/WorkspaceMainCanvas"
import { WorkspaceModals } from "@/components/workspace/WorkspaceModals"
import { WorkspaceMobileSheet } from "@/components/workspace/WorkspaceSidePanel"
import type { WorkspaceTab } from "@/components/workspace/WorkspaceTabsContent"
import { useIsDesktop } from "@/hooks/useIsDesktop"
import { useWorkspaceController } from "@/hooks/useWorkspaceController"

export type { WorkspaceTab }

export function ProjectWorkspacePage() {
  const navigate = useNavigate()
  const isDesktop = useIsDesktop()
  const { setBreadcrumbs, setHeaderActions } = useShell()
  const c = useWorkspaceController()

  React.useEffect(() => {
    if (!c.workspace) return
    setBreadcrumbs([{ label: "Projects", to: "/" }, { label: c.workspace.project.title }])
    setHeaderActions(
      <WorkspaceHeaderActions
        versionNum={c.workspace.version?.version_num ?? 0}
        versions={c.workspace.versions}
        assistantOpen={c.assistantOpen}
        onVersionChange={(nextV) => {
          if (!nextV) return
          c.setProposal(null)
          c.updateUrlParams({ v: nextV })
        }}
        onOpenHistory={() => c.setHistoryOpen(true)}
        onToggleAssistant={() => c.setAssistantOpen((o) => !o)}
        onOpenRename={() => c.setRenameOpen(true)}
        onOpenDelete={() => c.setDeleteOpen(true)}
      />
    )
    return () => setHeaderActions(null)
  }, [
    c.workspace,
    c.assistantOpen,
    c.setProposal,
    c.updateUrlParams,
    c.setHistoryOpen,
    c.setRenameOpen,
    c.setDeleteOpen,
    c.setAssistantOpen,
    setBreadcrumbs,
    setHeaderActions,
  ])

  if (c.loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-80" />
        <Skeleton className="h-[480px] w-full rounded-xl" />
      </div>
    )
  }

  if (c.error || !c.workspace) {
    return (
      <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
        <p>{c.error || "Project not found"}</p>
        <div className="mt-3 flex gap-2">
          <Button type="button" size="xs" variant="outline" onClick={() => void c.reload()}>
            Retry
          </Button>
          <Button type="button" size="xs" variant="ghost" onClick={() => navigate("/")}>
            Back to Projects
          </Button>
        </div>
      </div>
    )
  }

  const vNum = c.workspace.version?.version_num ?? 0
  const showingLiveRun =
    !c.displayArtifacts ||
    (c.aiBusy && (c.liveRun?.kind === "generate" || c.liveRun?.kind === "regenerate"))
  const sideProps = {
    streamStore: c.streamStore,
    query: c.aiQuery,
    onQueryChange: c.setAiQuery,
    busy: c.aiBusy,
    chatHistory: c.chatHistory,
    error: c.aiError,
    runStatus: c.liveRun?.status ?? c.workspace.project.status,
    progress: c.liveRun?.progress,
    currentAgent: c.liveRun?.current_agent,
    failedAgent: c.liveRun?.failed_agent,
    onSubmitRefine: async (q: string) => {
      if (!q.trim()) return
      c.setAiQuery("")
      await c.actions.launchRun({ kind: "refine", prompt: q.trim(), propose: true }, q.trim())
    },
    onPlanScale: (opts: { multiplier?: number; targetDau?: number }) =>
      c.actions.launchRun(
        { kind: "plan_scale", multiplier: opts.multiplier, target_dau: opts.targetDau, propose: true },
        `Plan for ${opts.multiplier ? `${opts.multiplier}x` : `${opts.targetDau?.toLocaleString()} DAU`}`
      ),
    onRegenerate: (promptText: string) =>
      c.actions.launchRun({ kind: "regenerate", prompt: promptText.trim() }, `Regenerate: ${promptText}`),
    onCancelRun: () => void c.actions.handleCancelRun(),
    onRetryRun: c.liveRun ? () => void c.actions.handleRetryRun() : undefined,
    onClearLogs: () => c.streamStore.clear(),
    defaultPrompt: c.workspace.version?.user_prompt ?? c.liveRun?.user_prompt ?? "",
    hasVersion: Boolean(c.workspace.version),
    hideTrace: showingLiveRun,
  }

  return (
    <div className="pb-16 lg:pb-0">
      {isDesktop ? (
        <ResizablePanelGroup orientation="horizontal" className="min-h-[600px] items-start gap-4">
          <ResizablePanel defaultSize={c.assistantOpen ? "68%" : "100%"} minSize="45%">
            <WorkspaceMainCanvas c={c} />
          </ResizablePanel>
          {c.assistantOpen ? (
            <>
              <ResizableHandle withHandle />
              <ResizablePanel defaultSize="32%" minSize="24%" maxSize="48%">
                <div className="sticky top-16 rounded-xl border bg-card p-3.5">
                  <WorkspaceChatBody {...sideProps} />
                </div>
              </ResizablePanel>
            </>
          ) : null}
        </ResizablePanelGroup>
      ) : (
        <>
          <WorkspaceMainCanvas c={c} />
          <WorkspaceMobileSheet {...sideProps} />
        </>
      )}

      <WorkspaceModals
        workspace={c.workspace}
        vNum={vNum}
        directTarget={c.actions.directTarget}
        directSaving={c.actions.directSaving}
        directError={c.actions.directError}
        onCloseDirect={() => c.actions.setDirectTarget(null)}
        onSaveDirect={c.actions.handleDirectEditSave}
        onAskAi={c.setAiQuery}
        historyOpen={c.historyOpen}
        onHistoryOpenChange={c.setHistoryOpen}
        historyBusy={c.actions.historyBusy}
        diffResult={c.actions.diffResult}
        onSelectVersion={(num) => {
          c.setProposal(null)
          c.updateUrlParams({ v: String(num) })
        }}
        onRestoreVersion={(num) => c.actions.handleRestoreVersion(num, () => c.setHistoryOpen(false))}
        onCompareVersions={c.actions.handleCompareVersions}
        renameOpen={c.renameOpen}
        onRenameOpenChange={c.setRenameOpen}
        deleteOpen={c.deleteOpen}
        onDeleteOpenChange={c.setDeleteOpen}
        projectBusy={c.actions.projectBusy}
        onRename={(t) => c.actions.handleRename(t, () => c.setRenameOpen(false))}
        onDelete={c.actions.handleDelete}
        blockerState={c.blocker.state}
        onBlockerStay={() => c.blocker.reset?.()}
        onBlockerLeave={() => {
          c.setDiscardPending(true)
          if (c.displayArtifacts) c.setMarkdownDraft(c.displayArtifacts.markdown_doc)
        }}
      />
    </div>
  )
}
