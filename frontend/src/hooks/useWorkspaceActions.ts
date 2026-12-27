import * as React from "react"
import { useNavigate } from "react-router-dom"

import type { DirectEditTarget } from "@/components/workspace/DirectEditDialogs"
import type { WorkspaceTab } from "@/components/workspace/WorkspaceTabsContent"
import {
  acceptProposal,
  cancelBackgroundRun,
  deleteProject,
  diffProjectVersions,
  directEditProject,
  enqueueProjectRun,
  renameProject,
  repairMermaid,
  restoreProjectVersion,
  retryBackgroundRun,
  updateAssumptions,
} from "@/lib/api"
import type {
  AgentRunSummary,
  MutationBatch,
  OperationSpec,
  ProjectWorkspaceResponse,
  ProposalOut,
  VersionDiffResponse,
} from "@/types/arch"

export function useWorkspaceActions({
  workspace,
  setWorkspace,
  liveRun,
  setLiveRun,
  proposal,
  setProposal,
  aiBusy,
  setAiBusy,
  setAiError,
  setReplayTrigger,
  appendChatTurn,
  updateUrlParams,
  reload,
  showToast,
}: {
  workspace: ProjectWorkspaceResponse | null
  setWorkspace: React.Dispatch<React.SetStateAction<ProjectWorkspaceResponse | null>>
  liveRun: AgentRunSummary | null
  setLiveRun: (run: AgentRunSummary | null) => void
  proposal: ProposalOut | null
  setProposal: (p: ProposalOut | null) => void
  aiBusy: boolean
  setAiBusy: (b: boolean) => void
  setAiError: (e: string | null) => void
  setReplayTrigger: React.Dispatch<React.SetStateAction<number>>
  appendChatTurn: (turn: { role: "user" | "assistant"; text: string; checkpointVersion?: number }) => void
  updateUrlParams: (updates: { tab?: WorkspaceTab; v?: string; file?: string }) => void
  reload: () => Promise<void>
  showToast: (msg: string, variant?: "default" | "success" | "error") => void
}) {
  const navigate = useNavigate()
  const [acceptingProposal, setAcceptingProposal] = React.useState(false)
  const [directTarget, setDirectTarget] = React.useState<DirectEditTarget>(null)
  const [directSaving, setDirectSaving] = React.useState(false)
  const [directError, setDirectError] = React.useState<string | null>(null)
  const [savingAssumptions, setSavingAssumptions] = React.useState(false)
  const [historyBusy, setHistoryBusy] = React.useState(false)
  const [diffResult, setDiffResult] = React.useState<VersionDiffResponse | null>(null)
  const [projectBusy, setProjectBusy] = React.useState(false)
  const [repairingKey, setRepairingKey] = React.useState<string | null>(null)

  const launchRun = async (
    payload: {
      kind: "regenerate" | "refine" | "plan_scale"
      prompt?: string
      multiplier?: number
      target_dau?: number
      propose?: boolean
    },
    userChatText?: string
  ) => {
    if (!workspace || aiBusy) return
    setAiBusy(true)
    setAiError(null)
    if (userChatText) appendChatTurn({ role: "user", text: userChatText })
    try {
      const started = await enqueueProjectRun(workspace.project.id, {
        ...payload,
        base_version_num: workspace.version?.version_num,
      })
      setLiveRun(started.run)
      setWorkspace((prev) => (prev ? { ...prev, project: started.project, active_run: started.run } : prev))
      setReplayTrigger((t) => t + 1)
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Failed to start background run")
      setAiBusy(false)
    }
  }

  const handleCancelRun = async () => {
    if (!liveRun) return
    try {
      setLiveRun(await cancelBackgroundRun(liveRun.id))
      setAiBusy(false)
      showToast("Run cancelled")
      await reload()
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Cancel failed", "error")
    }
  }

  const handleRetryRun = async () => {
    if (!liveRun) return
    try {
      const retried = await retryBackgroundRun(liveRun.id)
      setLiveRun(retried)
      setAiError(null)
      setWorkspace((prev) => (prev ? { ...prev, active_run: retried } : prev))
      setReplayTrigger((t) => t + 1)
      showToast("Retrying run from checkpoint")
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Retry failed", "error")
    }
  }

  const handleAcceptProposal = async () => {
    if (!workspace || !proposal) return
    setAcceptingProposal(true)
    setAiError(null)
    try {
      const saved = await acceptProposal(workspace.project.id, {
        base_version_num: proposal.base_version_num,
        user_prompt: proposal.user_prompt,
        change_summary: proposal.change_summary,
        spec: proposal.proposed_spec,
      })
      setProposal(null)
      setWorkspace(saved)
      appendChatTurn({
        role: "assistant",
        text: `Accepted: ${proposal.change_summary}`,
        checkpointVersion: saved.version?.version_num,
      })
      if (saved.version) {
        updateUrlParams({ v: String(saved.version.version_num) })
        showToast(`Saved version v${saved.version.version_num}`)
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Failed to save proposal")
    } finally {
      setAcceptingProposal(false)
    }
  }

  const handleDirectEditSave = async (batch: MutationBatch) => {
    if (!workspace?.version) return
    setDirectSaving(true)
    setDirectError(null)
    try {
      const saved = await directEditProject(workspace.project.id, {
        base_version_num: workspace.version.version_num,
        operations: batch,
      })
      setProposal(null)
      setWorkspace(saved)
      setDirectTarget(null)
      if (saved.version) {
        updateUrlParams({ v: String(saved.version.version_num) })
        showToast(`Saved direct edit as v${saved.version.version_num}`)
      }
    } catch (err) {
      setDirectError(err instanceof Error ? err.message : "Direct edit failed validation")
    } finally {
      setDirectSaving(false)
    }
  }

  const handleSaveAssumptions = async (payload: {
    dau: number
    operations: OperationSpec[]
    retention_years: number
    p99_latency_ms: number
  }) => {
    if (!workspace?.version) return
    setSavingAssumptions(true)
    setAiError(null)
    try {
      const updated = await updateAssumptions(workspace.project.id, {
        ...payload,
        base_version_num: workspace.version.version_num,
      })
      setProposal(null)
      setWorkspace(updated)
      if (updated.version) {
        updateUrlParams({ v: String(updated.version.version_num) })
        showToast(`Updated scale assumptions -> v${updated.version.version_num}`)
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Failed to update assumptions")
    } finally {
      setSavingAssumptions(false)
    }
  }

  const handleCompareVersions = async (fromV: number, toV: number) => {
    if (!workspace) return
    setHistoryBusy(true)
    try {
      setDiffResult(await diffProjectVersions(workspace.project.id, fromV, toV))
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Compare failed", "error")
    } finally {
      setHistoryBusy(false)
    }
  }

  const handleRestoreVersion = async (versionNum: number, closeHistory: () => void) => {
    if (!workspace) return
    setHistoryBusy(true)
    try {
      const saved = await restoreProjectVersion(workspace.project.id, versionNum)
      setProposal(null)
      setWorkspace(saved)
      closeHistory()
      if (saved.version) {
        updateUrlParams({ v: String(saved.version.version_num) })
        showToast(`Restored v${versionNum} as v${saved.version.version_num}`)
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Restore failed", "error")
    } finally {
      setHistoryBusy(false)
    }
  }

  const handleRename = async (nextTitle: string, closeRename: () => void) => {
    if (!workspace) return
    setProjectBusy(true)
    try {
      const updated = await renameProject(workspace.project.id, nextTitle)
      setWorkspace((prev) => (prev ? { ...prev, project: updated } : prev))
      closeRename()
      showToast("Project renamed")
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Rename failed", "error")
    } finally {
      setProjectBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!workspace) return
    setProjectBusy(true)
    try {
      await deleteProject(workspace.project.id)
      showToast("Project deleted")
      navigate("/")
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed", "error")
      setProjectBusy(false)
    }
  }

  const handleRepairMermaid = async (
    target: "hld" | "erd" | "seq",
    code: string,
    errText: string,
    onFixed: (repaired: string) => void
  ) => {
    setRepairingKey(target)
    setAiError(null)
    try {
      const repaired = await repairMermaid(code, errText)
      onFixed(repaired)
      showToast("Diagram repaired")
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Mermaid repair failed")
    } finally {
      setRepairingKey(null)
    }
  }

  return {
    acceptingProposal,
    directTarget,
    setDirectTarget,
    directSaving,
    directError,
    setDirectError,
    savingAssumptions,
    historyBusy,
    diffResult,
    projectBusy,
    repairingKey,
    launchRun,
    handleCancelRun,
    handleRetryRun,
    handleAcceptProposal,
    handleDirectEditSave,
    handleSaveAssumptions,
    handleCompareVersions,
    handleRestoreVersion,
    handleRename,
    handleDelete,
    handleRepairMermaid,
  }
}
