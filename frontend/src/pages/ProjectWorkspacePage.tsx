import * as React from "react"
import {
  AlertTriangle,
  Copy,
  Download,
  History,
  Pencil,
  Trash2,
  Wrench,
} from "lucide-react"
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from "react-router-dom"

import { AssumptionsTable } from "@/components/AssumptionsTable"
import { DiagramCanvas } from "@/components/DiagramCanvas"
import { MarkdownPreview, toggleTaskAtLine } from "@/components/markdown-preview"
import {
  LinkDialog,
  MarkdownStatusBar,
  MarkdownToolbar,
  useTextareaMarkdownAdapter,
} from "@/components/markdown-toolbar"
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ConfirmationCard } from "@/components/ai/ConfirmationCard"
import {
  DirectEditDialogs,
  type DirectEditTarget,
} from "@/components/workspace/DirectEditDialogs"
import { FilesView } from "@/components/workspace/FilesView"
import { VersionTimelineDrawer } from "@/components/workspace/VersionTimelineDrawer"
import {
  WorkspaceSidePanel,
  type ChatTurn,
} from "@/components/workspace/WorkspaceSidePanel"
import { useProjectWorkspace } from "@/hooks/useProjectWorkspace"
import { useStreamLogs } from "@/hooks/useStreamLogs"
import {
  acceptProposal,
  cancelBackgroundRun,
  deleteProject,
  diffProjectVersions,
  diffProposalFiles,
  directEditProject,
  enqueueProjectRun,
  getProjectFiles,
  getRunDetail,
  renameProject,
  repairMermaid,
  restoreProjectVersion,
  retryBackgroundRun,
  streamBackgroundRun,
  updateAssumptions,
} from "@/lib/api"
import { downloadTextFile } from "@/lib/presets"
import type {
  AgentRunSummary,
  ArchSpecData,
  MutationBatch,
  OperationSpec,
  ProjectFilesResponse,
  ProposalOut,
  VersionDiffResponse,
} from "@/types/arch"

export type WorkspaceTab = "hld" | "flows" | "data" | "api" | "assumptions" | "doc" | "files"

const WORKSPACE_TABS: { key: WorkspaceTab; label: string }[] = [
  { key: "hld", label: "HLD" },
  { key: "flows", label: "Flows" },
  { key: "data", label: "Data" },
  { key: "api", label: "API" },
  { key: "assumptions", label: "Assumptions" },
  { key: "doc", label: "Doc" },
  { key: "files", label: "Files" },
]

function normalizeTab(raw: string | null): WorkspaceTab {
  if (
    raw === "hld" ||
    raw === "flows" ||
    raw === "data" ||
    raw === "api" ||
    raw === "assumptions" ||
    raw === "doc" ||
    raw === "files"
  ) {
    return raw
  }
  return "hld"
}

export function ProjectWorkspacePage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { showToast } = useToast()

  const versionParam = searchParams.get("v")
  const selectedFileParam = searchParams.get("file")
  const activeTab = normalizeTab(searchParams.get("tab"))

  const { workspace, setWorkspace, loading, error, reload } = useProjectWorkspace(id, versionParam)

  const [proposal, setProposal] = React.useState<ProposalOut | null>(null)
  const [acceptingProposal, setAcceptingProposal] = React.useState(false)

  const [filesData, setFilesData] = React.useState<ProjectFilesResponse | null>(null)
  const [filesLoading, setFilesLoading] = React.useState(false)
  const [filesError, setFilesError] = React.useState<string | null>(null)

  const [directTarget, setDirectTarget] = React.useState<DirectEditTarget>(null)
  const [directSaving, setDirectSaving] = React.useState(false)
  const [directError, setDirectError] = React.useState<string | null>(null)

  const [historyOpen, setHistoryOpen] = React.useState(false)
  const [historyBusy, setHistoryBusy] = React.useState(false)
  const [diffResult, setDiffResult] = React.useState<VersionDiffResponse | null>(null)

  const [renameOpen, setRenameOpen] = React.useState(false)
  const [deleteOpen, setDeleteOpen] = React.useState(false)
  const [projectBusy, setProjectBusy] = React.useState(false)

  const [docMode, setDocMode] = React.useState<"preview" | "edit" | "split">("preview")
  const [markdownDraft, setMarkdownDraft] = React.useState("")
  const [linkDialogOpen, setLinkDialogOpen] = React.useState(false)

  const [hldCode, setHldCode] = React.useState("")
  const [erdCode, setErdCode] = React.useState("")
  const [seqIndex, setSeqIndex] = React.useState(0)
  const [seqCodes, setSeqCodes] = React.useState<string[]>([])
  const [repairingKey, setRepairingKey] = React.useState<string | null>(null)

  const [aiQuery, setAiQuery] = React.useState("")
  const [aiBusy, setAiBusy] = React.useState(false)
  const [chatHistory, setChatHistory] = React.useState<ChatTurn[]>([])
  const [aiError, setAiError] = React.useState<string | null>(null)
  const [savingAssumptions, setSavingAssumptions] = React.useState(false)
  const [liveRun, setLiveRun] = React.useState<AgentRunSummary | null>(null)
  const [replayTrigger, setReplayTrigger] = React.useState(0)

  const {
    stages,
    setStages,
    planSteps,
    affectedAgents,
    reviewFindings,
    applyEvent,
    clear: clearLogs,
  } = useStreamLogs()
  const STAGE_PROGRESS_MAP: Record<string, number> = React.useMemo(
    () => ({
      scope: 15,
      operations: 30,
      hld: 45,
      erd: 60,
      lld: 72,
      api: 84,
      narrative: 92,
      review: 96,
      compiling: 100,
      refine: 90,
      scale_plan: 90,
    }),
    []
  )
  const abortRef = React.useRef<AbortController | null>(null)
  const attachedRunIdRef = React.useRef<string | null>(null)
  const lastEventRef = React.useRef<{ runId: string; replay: number; lastId: number }>({
    runId: "",
    replay: -1,
    lastId: 0,
  })

  const editorRef = React.useRef<HTMLTextAreaElement>(null)
  const { adapter, stats, onChange: handleMarkdownChange, textareaProps } =
    useTextareaMarkdownAdapter({
      ref: editorRef,
      value: markdownDraft,
      onChange: setMarkdownDraft,
      onOpenLink: () => setLinkDialogOpen(true),
    })

  const displayArtifacts = proposal ? proposal.artifacts : workspace?.artifacts ?? null
  const displaySpec: ArchSpecData | undefined = proposal
    ? proposal.proposed_spec
    : workspace?.version?.arch_spec

  React.useEffect(() => {
    if (!workspace) return
    setLiveRun(workspace.active_run ?? null)
  }, [workspace])

  // Attach / replay / resume live stream when workspace has an active or recent background run
  React.useEffect(() => {
    const run = workspace?.active_run
    if (!run) return
    const isRunning = run.status === "queued" || run.status === "generating"
    const runKey = `${run.id}:${replayTrigger}:${isRunning ? "live" : run.status}`
    if (attachedRunIdRef.current === runKey) return
    attachedRunIdRef.current = runKey

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    let cancelled = false

    async function syncRun() {
      if (!run) return
      const isNewCursor =
        lastEventRef.current.runId !== run.id || lastEventRef.current.replay !== replayTrigger
      if (isNewCursor) {
        lastEventRef.current = { runId: run.id, replay: replayTrigger, lastId: 0 }
        clearLogs()
      }
      if (isRunning) {
        setAiBusy(true)
        setAiError(null)
        try {
          const resultData = await streamBackgroundRun(
            run.id,
            (evt) => {
              if (typeof evt.id === "number" && evt.id > lastEventRef.current.lastId) {
                lastEventRef.current.lastId = evt.id
              }
              applyEvent(evt)
              if (evt.type === "stage_start" || evt.type === "retry") {
                setLiveRun((prev) =>
                  prev
                    ? { ...prev, status: "generating", current_agent: evt.agent ?? evt.stage }
                    : prev
                )
              } else if (evt.type === "stage_done") {
                const nextPct = STAGE_PROGRESS_MAP[evt.stage]
                if (nextPct !== undefined) {
                  setLiveRun((prev) =>
                    prev ? { ...prev, progress: Math.max(prev.progress ?? 0, nextPct) } : prev
                  )
                }
              }
            },
            { afterId: lastEventRef.current.lastId, signal: controller.signal }
          )
          if (cancelled) return
          if (resultData && "proposal" in resultData && resultData.proposal) {
            const prop = resultData.proposal as ProposalOut
            setProposal(prop)
            setChatHistory((prev) => [
              ...prev,
              { id: `resp-${Date.now()}`, role: "assistant", text: prop.answer },
            ])
            showToast("Proposal ready — review and Accept or Discard")
          } else {
            if (resultData && typeof resultData.answer === "string") {
              setChatHistory((prev) => [
                ...prev,
                { id: `resp-${Date.now()}`, role: "assistant", text: String(resultData.answer) },
              ])
            }
            await reload()
          }
        } catch (err) {
          if (!cancelled && !(err instanceof DOMException && err.name === "AbortError")) {
            setAiError(err instanceof Error ? err.message : "Run failed")
            await reload()
          }
        } finally {
          if (!cancelled) setAiBusy(false)
        }
      } else {
        try {
          const detail = await getRunDetail(run.id)
          if (cancelled) return
          setLiveRun(detail)
          setAiError(detail.error_message)
          clearLogs()
          for (const ev of detail.events) {
            applyEvent(ev)
          }
        } catch {
          // ignore trace lookup failures when viewing old projects
        }
      }
    }

    void syncRun()
    return () => {
      cancelled = true
      controller.abort()
      if (attachedRunIdRef.current === runKey) {
        attachedRunIdRef.current = null
      }
    }
  }, [
    workspace?.active_run,
    replayTrigger,
    applyEvent,
    clearLogs,
    reload,
    showToast,
    setStages,
    STAGE_PROGRESS_MAP,
  ])

  React.useEffect(() => {
    if (!displayArtifacts) return
    setMarkdownDraft(displayArtifacts.markdown_doc)
    setHldCode(displayArtifacts.hld_mermaid)
    setErdCode(displayArtifacts.erd_mermaid)
    setSeqCodes(displayArtifacts.sequence_diagrams.map((s) => s.code))
    setSeqIndex(0)
  }, [displayArtifacts])

  const hasUnsavedDocEdits = Boolean(
    displayArtifacts && !proposal && markdownDraft !== displayArtifacts.markdown_doc
  )

  React.useEffect(() => {
    if (!hasUnsavedDocEdits) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [hasUnsavedDocEdits])

  const blocker = useBlocker(hasUnsavedDocEdits)
  const [discardPending, setDiscardPending] = React.useState(false)

  React.useEffect(() => {
    if (discardPending && !hasUnsavedDocEdits && blocker.state === "blocked") {
      setDiscardPending(false)
      blocker.proceed()
    }
  }, [discardPending, hasUnsavedDocEdits, blocker])

  const updateUrlParams = React.useCallback(
    (updates: { tab?: WorkspaceTab; v?: string; file?: string }) => {
      const next = new URLSearchParams(searchParams)
      if (updates.tab) next.set("tab", updates.tab)
      if (updates.v) next.set("v", updates.v)
      if (updates.file !== undefined) next.set("file", updates.file)
      setSearchParams(next)
    },
    [searchParams, setSearchParams]
  )

  const loadFiles = React.useCallback(async () => {
    if (!workspace || !workspace.version) return
    setFilesLoading(true)
    setFilesError(null)
    try {
      const data = proposal
        ? await diffProposalFiles(
            workspace.project.id,
            proposal.base_version_num,
            proposal.proposed_spec
          )
        : await getProjectFiles(workspace.project.id, workspace.version.version_num)
      setFilesData(data)
    } catch (err) {
      setFilesError(err instanceof Error ? err.message : "Failed to load compiled files")
    } finally {
      setFilesLoading(false)
    }
  }, [workspace, proposal])

  React.useEffect(() => {
    if (activeTab === "files" && workspace?.version) {
      void loadFiles()
    }
  }, [activeTab, workspace?.version, loadFiles])

  const handleSelectFile = React.useCallback(
    (filePath: string) => {
      updateUrlParams({ file: filePath })
    },
    [updateUrlParams]
  )

  const handleTabChange = (tab: WorkspaceTab) => {
    updateUrlParams({ tab })
  }

  const handleVersionChange = (nextV: string | null) => {
    if (!nextV) return
    setProposal(null)
    updateUrlParams({ v: nextV })
  }

  const handleRepairMermaid = async (
    target: "hld" | "erd" | "seq",
    code: string,
    errText: string
  ) => {
    setRepairingKey(target)
    setAiError(null)
    try {
      const repaired = await repairMermaid(code, errText)
      if (target === "hld") setHldCode(repaired)
      else if (target === "erd") setErdCode(repaired)
      else setSeqCodes((prev) => prev.map((c, idx) => (idx === seqIndex ? repaired : c)))
      showToast("Diagram repaired")
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Mermaid repair failed")
    } finally {
      setRepairingKey(null)
    }
  }

  const renderMermaidErrorSlot = (target: "hld" | "erd" | "seq", code: string) => {
    return (errText: string) => (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs">
        <span className="font-mono text-destructive">{errText}</span>
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={repairingKey === target}
          onClick={() => void handleRepairMermaid(target, code, errText)}
        >
          <Wrench className="size-3.5" />
          {repairingKey === target ? "Repairing..." : "Fix Syntax with AI"}
        </Button>
      </div>
    )
  }

  const launchProjectBackgroundRun = async (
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
    if (userChatText) {
      setChatHistory((prev) => [
        ...prev,
        { id: `usr-${Date.now()}`, role: "user", text: userChatText },
      ])
    }
    try {
      const started = await enqueueProjectRun(workspace.project.id, {
        ...payload,
        base_version_num: workspace.version?.version_num,
      })
      setLiveRun(started.run)
      setWorkspace((prev) =>
        prev ? { ...prev, project: started.project, active_run: started.run } : prev
      )
      setReplayTrigger((t) => t + 1)
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Failed to start background run")
      setAiBusy(false)
    }
  }

  const handleSubmitRefine = async (queryText: string) => {
    if (!queryText.trim()) return
    setAiQuery("")
    await launchProjectBackgroundRun(
      { kind: "refine", prompt: queryText.trim(), propose: true },
      queryText.trim()
    )
  }

  const handlePlanScale = async (opts: { multiplier?: number; targetDau?: number }) => {
    const label = opts.multiplier ? `${opts.multiplier}x` : `${opts.targetDau?.toLocaleString()} DAU`
    await launchProjectBackgroundRun(
      {
        kind: "plan_scale",
        multiplier: opts.multiplier,
        target_dau: opts.targetDau,
        propose: true,
      },
      `Plan for ${label}`
    )
  }

  const handleRegenerate = async (promptText: string) => {
    if (!promptText.trim()) return
    await launchProjectBackgroundRun(
      { kind: "regenerate", prompt: promptText.trim() },
      `Regenerate: ${promptText.trim()}`
    )
  }

  const handleCancelRun = async () => {
    if (!liveRun) return
    try {
      const cancelled = await cancelBackgroundRun(liveRun.id)
      setLiveRun(cancelled)
      setAiBusy(false)
      showToast("Run cancelled")
      await reload()
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Cancel failed", "default")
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
      setAiError(err instanceof Error ? err.message : "Retry failed")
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
      setChatHistory((prev) => [
        ...prev,
        {
          id: `ckpt-${Date.now()}`,
          role: "assistant",
          text: `Accepted: ${proposal.change_summary}`,
          checkpointVersion: saved.version?.version_num,
        },
      ])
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
    if (!workspace || !workspace.version) return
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
    if (!workspace || !workspace.version) return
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
      const res = await diffProjectVersions(workspace.project.id, fromV, toV)
      setDiffResult(res)
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Compare failed", "default")
    } finally {
      setHistoryBusy(false)
    }
  }

  const handleRestoreVersion = async (versionNum: number) => {
    if (!workspace) return
    setHistoryBusy(true)
    try {
      const saved = await restoreProjectVersion(workspace.project.id, versionNum)
      setProposal(null)
      setWorkspace(saved)
      setHistoryOpen(false)
      if (saved.version) {
        updateUrlParams({ v: String(saved.version.version_num) })
        showToast(`Restored v${versionNum} as v${saved.version.version_num}`)
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Restore failed", "default")
    } finally {
      setHistoryBusy(false)
    }
  }

  const handleRename = async (nextTitle: string) => {
    if (!workspace) return
    setProjectBusy(true)
    try {
      const updated = await renameProject(workspace.project.id, nextTitle)
      setWorkspace((prev) => (prev ? { ...prev, project: updated } : prev))
      setRenameOpen(false)
      showToast("Project renamed")
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Rename failed", "default")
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
      showToast(err instanceof Error ? err.message : "Delete failed", "default")
      setProjectBusy(false)
    }
  }

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard?.writeText(text)
      showToast(`Copied ${label}`)
    } catch {
      showToast("Copy failed", "default")
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-7 w-72 animate-pulse rounded bg-muted/50" />
        <div className="h-10 w-full animate-pulse rounded bg-muted/40" />
        <div className="h-[460px] animate-pulse rounded-xl border bg-muted/30" />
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
          <Button type="button" size="xs" variant="ghost" onClick={() => navigate("/")}>
            Back to Projects
          </Button>
        </div>
      </div>
    )
  }

  const vNum = workspace.version?.version_num ?? 0
  const nodes = displaySpec?.hld?.nodes ?? []
  const tables = displaySpec?.erd?.tables ?? []
  const endpoints = displaySpec?.api?.endpoints ?? []
  const scaleMetrics = displaySpec?.scale_metrics ?? workspace.version?.scale_metrics
  const operations = displaySpec?.operations ?? []
  const unresolvedFindings =
    displaySpec?.review_findings && displaySpec.review_findings.length > 0
      ? displaySpec.review_findings
      : reviewFindings

  return (
    <div className="space-y-4 pb-16 lg:pb-0">
      {/* Top workspace bar */}
      <div className="flex flex-col gap-3 border-b pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Link to="/" className="hover:text-foreground hover:underline">
              Projects
            </Link>
            <span>/</span>
            <span className="font-medium text-foreground">{workspace.project.title}</span>
          </nav>
          <h1 className="text-xl font-bold tracking-tight">{workspace.project.title}</h1>
          {displaySpec?.summary ? (
            <p className="text-xs text-muted-foreground">{String(displaySpec.summary)}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {vNum > 0 ? <Badge variant="secondary">v{vNum}</Badge> : null}
          {workspace.versions.length > 0 ? (
            <Select value={String(vNum)} onValueChange={handleVersionChange}>
              <SelectTrigger aria-label="Select version" className="h-8 w-[170px] text-xs">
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
          ) : null}

          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={workspace.versions.length === 0}
            onClick={() => setHistoryOpen(true)}
          >
            <History className="size-3.5" />
            History
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => setRenameOpen(true)}
          >
            <Pencil className="size-3.5" />
            Rename
          </Button>
          <Button
            type="button"
            size="xs"
            variant="destructive"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="size-3.5" />
            Delete
          </Button>
        </div>
      </div>

      {/* Main split: Center tabs + Resizable Chat & Trace Side Panel */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 space-y-4">
          {proposal ? (
            <ConfirmationCard
              proposal={proposal}
              accepting={acceptingProposal}
              onAccept={handleAcceptProposal}
              onDiscard={() => setProposal(null)}
            />
          ) : null}

          {unresolvedFindings.length > 0 ? (
            <div className="space-y-1 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-300">
                <AlertTriangle className="size-4 shrink-0" />
                Unresolved Reviewer Findings (after max review rounds)
              </div>
              <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
                {unresolvedFindings.map((finding, idx) => (
                  <li key={idx}>{finding}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {!displayArtifacts ? (
            <Card className="p-6">
              <div className="space-y-2 text-sm">
                <p className="font-semibold capitalize">
                  Status: {liveRun?.status ?? workspace.project.status ?? "queued"}
                  {liveRun?.current_agent ? ` · Current agent: ${liveRun.current_agent}` : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  {liveRun?.status === "failed" || liveRun?.status === "interrupted" || liveRun?.status === "cancelled"
                    ? liveRun.error_message || "Run stopped before v1 completed. Use Retry in the Trace panel to resume from the failed agent."
                    : "The specialized multi-agent team is building your architecture in the background. You can watch live progress in Chat & Trace, refresh, or navigate away safely."}
                </p>
              </div>
            </Card>
          ) : (
            <>
              {/* Center navigation tabs */}
          <div
            role="tablist"
            aria-label="Workspace views"
            className="flex flex-wrap gap-1.5 border-b pb-2.5"
          >
            {WORKSPACE_TABS.map((tab) => {
              const selected = activeTab === tab.key
              return (
                <Button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  size="sm"
                  variant={selected ? "default" : "outline"}
                  onClick={() => handleTabChange(tab.key)}
                >
                  {tab.label}
                </Button>
              )
            })}
          </div>

          {/* Tab: HLD */}
          {activeTab === "hld" ? (
            <div className="space-y-4">
              {scaleMetrics ? <ScaleSummaryGrid scale={scaleMetrics} /> : null}

              <Card>
                <CardHeader className="border-b pb-3">
                  <CardTitle className="text-base">High-Level Design (HLD)</CardTitle>
                </CardHeader>
                <CardContent className="p-4">
                  <DiagramCanvas
                    code={hldCode}
                    downloadName="hld-diagram"
                    renderError={renderMermaidErrorSlot("hld", hldCode)}
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="border-b pb-3">
                  <CardTitle className="text-sm font-semibold">
                    Components (click any component to edit, remove, or ask AI)
                  </CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-2">
                  {nodes.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No components defined.</p>
                  ) : (
                    nodes.map((node) => {
                      const isAdded = proposal?.diff.added_nodes.includes(node.id)
                      const isChanged = proposal?.diff.changed_nodes.includes(node.id)
                      return (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => {
                            setDirectError(null)
                            setDirectTarget({ type: "node", node })
                          }}
                          className="flex flex-col gap-1 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/60 hover:bg-muted/30"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-sm font-semibold">{node.label}</span>
                            <div className="flex items-center gap-1">
                              {isAdded ? <Badge variant="default">+ Added</Badge> : null}
                              {isChanged ? <Badge variant="secondary">~ Changed</Badge> : null}
                              <Badge variant="outline" className="text-[10px]">
                                {node.technology}
                              </Badge>
                            </div>
                          </div>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {node.id} · {node.kind} · {node.layer}
                          </span>
                          {node.justification ? (
                            <span className="text-xs text-muted-foreground">
                              Basis: {node.justification}
                            </span>
                          ) : null}
                        </button>
                      )
                    })
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}

          {/* Tab: Flows */}
          {activeTab === "flows" ? (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
                <CardTitle className="text-base">Sequence Flows (LLD)</CardTitle>
                <div className="flex flex-wrap gap-1.5">
                  {displayArtifacts.sequence_diagrams.map((flow, idx) => (
                    <Button
                      key={flow.name}
                      type="button"
                      size="xs"
                      variant={seqIndex === idx ? "secondary" : "outline"}
                      onClick={() => setSeqIndex(idx)}
                    >
                      {flow.name}
                    </Button>
                  ))}
                </div>
              </CardHeader>
              <CardContent className="p-4">
                {seqCodes[seqIndex] ? (
                  <DiagramCanvas
                    code={seqCodes[seqIndex]}
                    downloadName={`sequence-${seqIndex + 1}`}
                    renderError={renderMermaidErrorSlot("seq", seqCodes[seqIndex])}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">No sequence flows available.</p>
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* Tab: Data */}
          {activeTab === "data" ? (
            <div className="space-y-4">
              <Card>
                <CardHeader className="border-b pb-3">
                  <CardTitle className="text-base">Entity-Relationship Diagram (ERD)</CardTitle>
                </CardHeader>
                <CardContent className="p-4">
                  <DiagramCanvas
                    code={erdCode}
                    downloadName="erd-diagram"
                    renderError={renderMermaidErrorSlot("erd", erdCode)}
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="border-b pb-3">
                  <CardTitle className="text-sm font-semibold">
                    Tables (click any table to edit columns, remove, or ask AI)
                  </CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-2">
                  {tables.map((table) => {
                    const isAdded = proposal?.diff.added_tables.includes(table.name)
                    const isChanged = proposal?.diff.changed_tables.includes(table.name)
                    return (
                      <button
                        key={table.name}
                        type="button"
                        onClick={() => {
                          setDirectError(null)
                          setDirectTarget({ type: "table", table })
                        }}
                        className="flex flex-col gap-1 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/60 hover:bg-muted/30"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-sm font-semibold">{table.name}</span>
                          <div className="flex items-center gap-1">
                            {isAdded ? <Badge variant="default">+ Added</Badge> : null}
                            {isChanged ? <Badge variant="secondary">~ Changed</Badge> : null}
                            <Badge variant="outline" className="text-[10px]">
                              {table.columns.length} cols
                            </Badge>
                          </div>
                        </div>
                        {table.description ? (
                          <span className="text-xs text-muted-foreground">{table.description}</span>
                        ) : null}
                      </button>
                    )
                  })}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
                  <CardTitle className="text-base">PostgreSQL DDL</CardTitle>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => void copyText(displayArtifacts.sql_ddl, "SQL DDL")}
                    >
                      <Copy className="size-3" />
                      Copy SQL
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        downloadTextFile(
                          `${workspace.project.slug}-v${vNum}.sql`,
                          displayArtifacts.sql_ddl,
                          "text/sql"
                        )
                        showToast("Downloaded SQL DDL")
                      }}
                    >
                      <Download className="size-3" />
                      Download .sql
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="p-4">
                  <MarkdownPreview
                    content={`\`\`\`sql\n${displayArtifacts.sql_ddl}\n\`\`\``}
                    compact
                    typesetClassName="typeset-docs max-w-none"
                  />
                </CardContent>
              </Card>
            </div>
          ) : null}

          {/* Tab: API */}
          {activeTab === "api" ? (
            <div className="space-y-4">
              <Card>
                <CardHeader className="border-b pb-3">
                  <CardTitle className="text-sm font-semibold">
                    Endpoints (click any endpoint to edit, remove, or ask AI)
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 p-4">
                  {endpoints.map((ep) => {
                    const key = `${ep.method} ${ep.path}`
                    const isAdded = proposal?.diff.added_endpoints.includes(key)
                    const isChanged = proposal?.diff.changed_endpoints.includes(key)
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          setDirectError(null)
                          setDirectTarget({ type: "endpoint", endpoint: ep })
                        }}
                        className="flex w-full flex-col gap-1 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/60 hover:bg-muted/30"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold">
                            {ep.method} {ep.path}
                          </span>
                          <div className="flex items-center gap-1">
                            {isAdded ? <Badge variant="default">+ Added</Badge> : null}
                            {isChanged ? <Badge variant="secondary">~ Changed</Badge> : null}
                            <Badge variant="outline" className="text-[10px]">
                              {ep.auth ?? "none"}
                            </Badge>
                          </div>
                        </div>
                        <span className="text-xs text-muted-foreground">{ep.summary}</span>
                      </button>
                    )
                  })}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
                  <CardTitle className="text-base">OpenAPI 3.1 Specification</CardTitle>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => void copyText(displayArtifacts.openapi_yaml, "OpenAPI YAML")}
                    >
                      <Copy className="size-3" />
                      Copy YAML
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        downloadTextFile(
                          `${workspace.project.slug}-openapi-v${vNum}.yaml`,
                          displayArtifacts.openapi_yaml,
                          "application/yaml"
                        )
                        showToast("Downloaded OpenAPI YAML")
                      }}
                    >
                      <Download className="size-3" />
                      Download YAML
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="p-4">
                  <MarkdownPreview
                    content={`\`\`\`yaml\n${displayArtifacts.openapi_yaml}\n\`\`\``}
                    compact
                    typesetClassName="typeset-docs max-w-none"
                  />
                </CardContent>
              </Card>
            </div>
          ) : null}

          {/* Tab: Assumptions */}
          {activeTab === "assumptions" && scaleMetrics ? (
            <div className="space-y-4">
              <ScaleSummaryGrid scale={scaleMetrics} />
              <AssumptionsTable
                scale={scaleMetrics}
                operations={operations}
                saving={savingAssumptions}
                onSave={handleSaveAssumptions}
              />
            </div>
          ) : null}

          {/* Tab: Doc */}
          {activeTab === "doc" ? (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">Design Document</CardTitle>
                  {hasUnsavedDocEdits ? (
                    <Badge variant="outline" className="border-amber-500/60 text-amber-600">
                      Local scratch edits (not saved to server)
                    </Badge>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(["preview", "split", "edit"] as const).map((m) => (
                    <Button
                      key={m}
                      type="button"
                      size="xs"
                      variant={docMode === m ? "secondary" : "ghost"}
                      onClick={() => setDocMode(m)}
                      className="capitalize"
                    >
                      {m}
                    </Button>
                  ))}
                  {hasUnsavedDocEdits ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setMarkdownDraft(displayArtifacts.markdown_doc)}
                    >
                      Reset
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => void copyText(markdownDraft, "Markdown")}
                  >
                    <Copy className="size-3" />
                    Copy
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      downloadTextFile(
                        `${workspace.project.slug}-v${vNum}.md`,
                        markdownDraft,
                        "text/markdown"
                      )
                      showToast("Downloaded Design Doc (.md)")
                    }}
                  >
                    <Download className="size-3" />
                    Download .md
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 p-4">
                {docMode !== "preview" ? (
                  <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                    <span>
                      Edits here are temporary scratch notes and are <strong>not saved to the server</strong>. Export or use the AI assistant to persist changes as a version.
                    </span>
                  </div>
                ) : null}

                <div className={docMode === "split" ? "grid grid-cols-1 gap-4 lg:grid-cols-2" : ""}>
                  {docMode !== "preview" ? (
                    <div className="overflow-hidden rounded-lg border bg-background">
                      <MarkdownToolbar
                        adapter={adapter}
                        toolbar="simple"
                        onOpenLinkDialog={() => setLinkDialogOpen(true)}
                      />
                      <Textarea
                        ref={editorRef}
                        aria-label="Markdown editor"
                        value={markdownDraft}
                        onChange={(e) => handleMarkdownChange(e.target.value)}
                        {...textareaProps}
                        className="min-h-[500px] resize-y rounded-none border-0 font-mono text-xs focus-visible:ring-0"
                      />
                      <MarkdownStatusBar stats={stats} />
                      <LinkDialog
                        open={linkDialogOpen}
                        onOpenChange={setLinkDialogOpen}
                        onSubmit={(linkMarkdown) => adapter.insertText(linkMarkdown)}
                      />
                    </div>
                  ) : null}

                  {docMode !== "edit" ? (
                    <div className="rounded-lg border bg-background">
                      <MarkdownPreview
                        content={markdownDraft}
                        compact
                        typesetClassName="typeset-docs max-w-none"
                        onToggleTask={(line) =>
                          setMarkdownDraft((prev) => toggleTaskAtLine(prev, line))
                        }
                      />
                    </div>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {/* Tab: Files */}
          {activeTab === "files" ? (
            <FilesView
              projectId={workspace.project.id}
              filesData={filesData}
              loading={filesLoading}
              error={filesError}
              selectedFilePath={selectedFileParam}
              onSelectFile={handleSelectFile}
              onRetry={() => void loadFiles()}
            />
          ) : null}
            </>
          )}
        </div>

        {/* Always-visible resizable Chat & Trace panel (mobile Sheet) */}
        <WorkspaceSidePanel
          query={aiQuery}
          onQueryChange={setAiQuery}
          busy={aiBusy}
          chatHistory={chatHistory}
          error={aiError}
          stages={stages}
          runStatus={liveRun?.status ?? workspace.project.status}
          progress={liveRun?.progress}
          currentAgent={liveRun?.current_agent}
          failedAgent={liveRun?.failed_agent}
          planSteps={planSteps}
          affectedAgents={affectedAgents}
          onSubmitRefine={handleSubmitRefine}
          onPlanScale={handlePlanScale}
          onRegenerate={handleRegenerate}
          onCancelRun={() => void handleCancelRun()}
          onRetryRun={liveRun ? () => void handleRetryRun() : undefined}
          onClearLogs={clearLogs}
          defaultPrompt={workspace.version?.user_prompt ?? liveRun?.user_prompt ?? ""}
          hasVersion={Boolean(workspace.version)}
        />
      </div>

      {/* Direct edit modal */}
      <DirectEditDialogs
        target={directTarget}
        saving={directSaving}
        error={directError}
        onClose={() => setDirectTarget(null)}
        onSave={handleDirectEditSave}
        onAskAi={(prompt) => setAiQuery(prompt)}
      />

      {/* Version timeline, compare & restore dialog */}
      <VersionTimelineDrawer
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        versions={workspace.versions}
        activeVersionNum={vNum}
        busy={historyBusy}
        diffResult={diffResult}
        onSelectVersion={(num) => handleVersionChange(String(num))}
        onRestoreVersion={handleRestoreVersion}
        onCompareVersions={handleCompareVersions}
      />

      <RenameProjectDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        initialTitle={workspace.project.title}
        busy={projectBusy}
        onSubmit={handleRename}
      />

      <DeleteProjectDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        projectTitle={workspace.project.title}
        busy={projectBusy}
        onConfirm={handleDelete}
      />

      {/* Unsaved Doc Edits Leave Guard */}
      <Dialog
        open={blocker.state === "blocked"}
        onOpenChange={(open) => !open && blocker.reset?.()}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard unsaved document edits?</DialogTitle>
            <DialogDescription>
              Your local edits in the Design Doc editor are not saved to the server. Leaving now will discard them.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => blocker.reset?.()}>
              Stay
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setDiscardPending(true)
                if (displayArtifacts) setMarkdownDraft(displayArtifacts.markdown_doc)
              }}
            >
              Leave &amp; Discard
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
