import { AlertTriangleIcon, WrenchIcon } from "lucide-react"

import { ConfirmationCard } from "@/components/ai/ConfirmationCard"
import { LiveRunMainView } from "@/components/ai/LiveRunMainView"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { WorkspaceTabsBody, type WorkspaceTab } from "@/components/workspace/WorkspaceTabsContent"
import { WORKSPACE_TABS, type useWorkspaceController } from "@/hooks/useWorkspaceController"

export function WorkspaceMainCanvas({
  c,
}: {
  c: ReturnType<typeof useWorkspaceController>
}) {
  if (!c.workspace) return null
  const unresolvedFindings = c.displaySpec?.review_findings ?? []

  return (
    <div className="min-w-0 space-y-4">
      {c.proposal ? (
        <ConfirmationCard
          proposal={c.proposal}
          accepting={c.actions.acceptingProposal}
          onAccept={c.actions.handleAcceptProposal}
          onDiscard={() => c.setProposal(null)}
        />
      ) : null}

      {unresolvedFindings.length > 0 ? (
        <div className="space-y-1 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-300">
            <AlertTriangleIcon className="size-4 shrink-0" />
            Unresolved Reviewer Findings
          </div>
          <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
            {unresolvedFindings.map((f, idx) => (
              <li key={idx}>{f}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {!c.displayArtifacts ||
      (c.aiBusy && (c.liveRun?.kind === "generate" || c.liveRun?.kind === "regenerate")) ? (
        <LiveRunMainView
          streamStore={c.streamStore}
          onCancel={() => void c.actions.handleCancelRun()}
          onRetry={c.liveRun ? () => void c.actions.handleRetryRun() : undefined}
        />
      ) : (
        <>
          <Tabs
            value={c.activeTab}
            onValueChange={(val) => c.updateUrlParams({ tab: val as WorkspaceTab })}
          >
            <div className="overflow-x-auto pb-1">
              <TabsList>
                {WORKSPACE_TABS.map((t) => (
                  <TabsTrigger key={t.key} value={t.key}>
                    {t.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          </Tabs>

          <WorkspaceTabsBody
            activeTab={c.activeTab}
            workspace={c.workspace}
            displaySpec={c.displaySpec}
            displayArtifacts={c.displayArtifacts}
            proposal={c.proposal}
            scaleMetrics={c.displaySpec?.scale_metrics ?? c.workspace.version?.scale_metrics}
            hldCode={c.hldCode}
            erdCode={c.erdCode}
            seqIndex={c.seqIndex}
            seqCodes={c.seqCodes}
            markdownDraft={c.markdownDraft}
            hasUnsavedDocEdits={c.hasUnsavedDocEdits}
            savingAssumptions={c.actions.savingAssumptions}
            filesData={c.filesData}
            filesLoading={c.filesLoading}
            filesError={c.filesError}
            selectedFilePath={c.selectedFileParam}
            onSelectTab={(tab) => c.updateUrlParams({ tab })}
            onSelectDirectTarget={(target) => {
              c.actions.setDirectError(null)
              c.actions.setDirectTarget(target)
            }}
            onSelectSeqIndex={c.setSeqIndex}
            onChangeMarkdownDraft={c.setMarkdownDraft}
            onCopyText={(text, label) => {
              void navigator.clipboard?.writeText(text)
              c.showToast(`Copied ${label}`)
            }}
            onToast={(msg) => c.showToast(msg)}
            onSaveAssumptions={c.actions.handleSaveAssumptions}
            onSelectFile={(file) => c.updateUrlParams({ file })}
            onRetryFiles={() => void c.loadFiles()}
            renderMermaidError={(target, code) => (errText: string) => (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs">
                <span className="font-mono text-destructive">{errText}</span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={c.actions.repairingKey === target}
                  onClick={() =>
                    void c.actions.handleRepairMermaid(target, code, errText, (fixed) => {
                      if (target === "hld") c.setHldCode(fixed)
                      else if (target === "erd") c.setErdCode(fixed)
                      else
                        c.setSeqCodes((prev) =>
                          prev.map((codeItem, i) => (i === c.seqIndex ? fixed : codeItem))
                        )
                    })
                  }
                >
                  <WrenchIcon className="size-3.5" />
                  {c.actions.repairingKey === target ? "Repairing..." : "Fix Syntax with AI"}
                </Button>
              </div>
            )}
          />
        </>
      )}
    </div>
  )
}
