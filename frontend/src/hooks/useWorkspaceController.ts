import * as React from "react"
import { useBlocker, useParams, useSearchParams } from "react-router-dom"

import { useToast } from "@/components/ToastProvider"
import type { ChatTurn } from "@/components/workspace/WorkspaceChatBody"
import type { WorkspaceTab } from "@/components/workspace/WorkspaceTabsContent"
import { useProjectWorkspace } from "@/hooks/useProjectWorkspace"
import { createRunStreamStore } from "@/hooks/useRunStreamStore"
import { useRunSyncEffect } from "@/hooks/useRunSyncEffect"
import { useWorkspaceActions } from "@/hooks/useWorkspaceActions"
import { diffProposalFiles, getProjectFiles } from "@/lib/api"
import type { AgentRunSummary, ProjectFilesResponse, ProposalOut } from "@/types/arch"

export const WORKSPACE_TABS: { key: WorkspaceTab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "hld", label: "Architecture" },
  { key: "flows", label: "Flows" },
  { key: "data", label: "Data" },
  { key: "api", label: "API" },
  { key: "assumptions", label: "Assumptions" },
  { key: "files", label: "Files" },
  { key: "doc", label: "Doc" },
]

function normalizeTab(raw: string | null): WorkspaceTab {
  if (WORKSPACE_TABS.some((t) => t.key === raw)) return raw as WorkspaceTab
  return "overview"
}

export function useWorkspaceController() {
  const { id } = useParams<{ id: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const { showToast } = useToast()

  const activeTab = normalizeTab(searchParams.get("tab"))
  const selectedFileParam = searchParams.get("file")
  const { workspace, setWorkspace, loading, error, reload } = useProjectWorkspace(id, searchParams.get("v"))

  const [proposal, setProposal] = React.useState<ProposalOut | null>(null)
  const [filesData, setFilesData] = React.useState<ProjectFilesResponse | null>(null)
  const [filesLoading, setFilesLoading] = React.useState(false)
  const [filesError, setFilesError] = React.useState<string | null>(null)
  const [historyOpen, setHistoryOpen] = React.useState(false)
  const [renameOpen, setRenameOpen] = React.useState(false)
  const [deleteOpen, setDeleteOpen] = React.useState(false)
  const [assistantOpen, setAssistantOpen] = React.useState(true)
  const [markdownDraft, setMarkdownDraft] = React.useState("")
  const [hldCode, setHldCode] = React.useState("")
  const [erdCode, setErdCode] = React.useState("")
  const [seqIndex, setSeqIndex] = React.useState(0)
  const [seqCodes, setSeqCodes] = React.useState<string[]>([])
  const [aiQuery, setAiQuery] = React.useState("")
  const [aiBusy, setAiBusy] = React.useState(false)
  const [chatHistory, setChatHistory] = React.useState<ChatTurn[]>([])
  const [aiError, setAiError] = React.useState<string | null>(null)
  const [liveRun, setLiveRun] = React.useState<AgentRunSummary | null>(null)
  const [replayTrigger, setReplayTrigger] = React.useState(0)

  const streamStore = React.useMemo(() => createRunStreamStore(), [])
  React.useEffect(() => () => streamStore.dispose(), [streamStore])

  const appendChatTurn = React.useCallback(
    (turn: Omit<ChatTurn, "id">) =>
      setChatHistory((prev) => [...prev, { id: `turn-${Date.now()}-${prev.length}`, ...turn }]),
    []
  )
  const onAssistantMessage = React.useCallback(
    (text: string) => appendChatTurn({ role: "assistant", text }),
    [appendChatTurn]
  )

  useRunSyncEffect({
    activeRun: workspace?.active_run,
    replayTrigger,
    streamStore,
    reload,
    setLiveRun,
    setProposal,
    onAssistantMessage,
    setAiBusy,
    setAiError,
    showToast,
  })

  const displayArtifacts = proposal ? proposal.artifacts : workspace?.artifacts ?? null
  const displaySpec = proposal ? proposal.proposed_spec : workspace?.version?.arch_spec

  React.useEffect(() => {
    if (workspace) setLiveRun(workspace.active_run ?? null)
  }, [workspace])

  React.useEffect(() => {
    if (!displayArtifacts) return
    setMarkdownDraft(displayArtifacts.markdown_doc)
    setHldCode(displayArtifacts.hld_mermaid)
    setErdCode(displayArtifacts.erd_mermaid)
    setSeqCodes(displayArtifacts.sequence_diagrams.map((s) => s.code))
    setSeqIndex(0)
  }, [displayArtifacts])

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

  const actions = useWorkspaceActions({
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
  })

  const hasUnsavedDocEdits = Boolean(displayArtifacts && !proposal && markdownDraft !== displayArtifacts.markdown_doc)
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

  const loadFiles = React.useCallback(async () => {
    if (!workspace?.version) return
    setFilesLoading(true)
    setFilesError(null)
    try {
      setFilesData(
        proposal
          ? await diffProposalFiles(workspace.project.id, proposal.base_version_num, proposal.proposed_spec)
          : await getProjectFiles(workspace.project.id, workspace.version.version_num)
      )
    } catch (err) {
      setFilesError(err instanceof Error ? err.message : "Failed to load compiled files")
    } finally {
      setFilesLoading(false)
    }
  }, [workspace, proposal])

  React.useEffect(() => {
    if (activeTab === "files" && workspace?.version) void loadFiles()
  }, [activeTab, workspace?.version, loadFiles])

  return {
    activeTab,
    selectedFileParam,
    workspace,
    loading,
    error,
    reload,
    proposal,
    setProposal,
    filesData,
    filesLoading,
    filesError,
    loadFiles,
    historyOpen,
    setHistoryOpen,
    renameOpen,
    setRenameOpen,
    deleteOpen,
    setDeleteOpen,
    assistantOpen,
    setAssistantOpen,
    markdownDraft,
    setMarkdownDraft,
    hldCode,
    setHldCode,
    erdCode,
    setErdCode,
    seqIndex,
    setSeqIndex,
    seqCodes,
    setSeqCodes,
    aiQuery,
    setAiQuery,
    aiBusy,
    chatHistory,
    aiError,
    liveRun,
    streamStore,
    displayArtifacts,
    displaySpec,
    hasUnsavedDocEdits,
    blocker,
    setDiscardPending,
    updateUrlParams,
    actions,
    showToast,
  }
}
