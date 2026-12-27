import * as React from "react"
import { AlertTriangle, Copy, Download, Send, Wrench } from "lucide-react"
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
import { StreamLogPanel } from "@/components/StreamLogPanel"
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
import { useProjectWorkspace } from "@/hooks/useProjectWorkspace"
import { useStreamLogs } from "@/hooks/useStreamLogs"
import { planProjectScaleStream, refineProjectStream, repairMermaid, updateAssumptions } from "@/lib/api"
import { downloadTextFile, PROJECT_OPTIONS, type ProjectOptionKey } from "@/lib/presets"
import type { OperationSpec } from "@/types/arch"

export function ProjectOptionPage() {
  const { id, option } = useParams<{ id: string; option: string }>()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const versionParam = searchParams.get("v")
  const { showToast } = useToast()

  const { workspace, setWorkspace, loading, error, reload } = useProjectWorkspace(id, versionParam)
  const activeOption = PROJECT_OPTIONS.find((o) => o.key === option)
  const optionKey = activeOption?.key as ProjectOptionKey | undefined

  const [docMode, setDocMode] = React.useState<"preview" | "edit" | "split">("preview")
  const [markdownDraft, setMarkdownDraft] = React.useState("")
  const [linkDialogOpen, setLinkDialogOpen] = React.useState(false)

  const [hldCode, setHldCode] = React.useState("")
  const [erdCode, setErdCode] = React.useState("")
  const [seqIndex, setSeqIndex] = React.useState(0)
  const [seqCodes, setSeqCodes] = React.useState<string[]>([])
  const [repairingKey, setRepairingKey] = React.useState<string | null>(null)
  const [actionError, setActionError] = React.useState<string | null>(null)

  const [refineQuery, setRefineQuery] = React.useState("")
  const [refining, setRefining] = React.useState(false)
  const [customScaleDau, setCustomScaleDau] = React.useState("")
  const [scaleExplanation, setScaleExplanation] = React.useState<{
    bottleneck: string
    addedOrChanged: string[]
  } | null>(null)
  const [savingAssumptions, setSavingAssumptions] = React.useState(false)
  const [lastAnswer, setLastAnswer] = React.useState<{ text: string; mutated: boolean } | null>(null)
  const { stages, applyEvent, clear: clearLogs } = useStreamLogs()
  const abortRef = React.useRef<AbortController | null>(null)

  const editorRef = React.useRef<HTMLTextAreaElement>(null)
  const { adapter, stats, onChange: handleMarkdownChange, textareaProps } =
    useTextareaMarkdownAdapter({
      ref: editorRef,
      value: markdownDraft,
      onChange: setMarkdownDraft,
      onOpenLink: () => setLinkDialogOpen(true),
    })

  React.useEffect(() => {
    if (!workspace) return
    setMarkdownDraft(workspace.artifacts.markdown_doc)
    setHldCode(workspace.artifacts.hld_mermaid)
    setErdCode(workspace.artifacts.erd_mermaid)
    setSeqCodes(workspace.artifacts.sequence_diagrams.map((s) => s.code))
    setSeqIndex(0)
  }, [workspace])

  const hasUnsavedDocEdits = Boolean(
    workspace && markdownDraft !== workspace.artifacts.markdown_doc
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

  const handleVersionChange = (nextV: string | null) => {
    if (!nextV) return
    setSearchParams({ v: nextV })
  }

  const handleRepairMermaid = async (
    target: "hld" | "erd" | "seq",
    code: string,
    errText: string
  ) => {
    setRepairingKey(target)
    setActionError(null)
    try {
      const repaired = await repairMermaid(code, errText)
      if (target === "hld") setHldCode(repaired)
      else if (target === "erd") setErdCode(repaired)
      else setSeqCodes((prev) => prev.map((c, idx) => (idx === seqIndex ? repaired : c)))
      showToast("Diagram repaired")
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Mermaid repair failed")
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

  const handleRefine = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!workspace || !refineQuery.trim() || refining) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setRefining(true)
    setActionError(null)
    clearLogs()
    try {
      const res = await refineProjectStream(
        workspace.project.id,
        {
          query: refineQuery.trim(),
          base_version_num: workspace.version.version_num,
        },
        (evt) => applyEvent(evt),
        controller.signal
      )
      setLastAnswer({ text: res.answer, mutated: res.mutated })
      if (res.mutated) {
        setWorkspace(res)
        setSearchParams({ v: String(res.version.version_num) })
        showToast(`Created version v${res.version.version_num}`)
      }
      setScaleExplanation(null)
      setRefineQuery("")
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setActionError("Refinement cancelled.")
      } else {
        setActionError(err instanceof Error ? err.message : "Refinement failed")
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setRefining(false)
    }
  }

  const handlePlanScale = async (opts: { multiplier?: number; target_dau?: number }) => {
    if (!workspace || refining) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setRefining(true)
    setActionError(null)
    clearLogs()
    try {
      const res = await planProjectScaleStream(
        workspace.project.id,
        {
          ...opts,
          base_version_num: workspace.version.version_num,
        },
        (evt) => applyEvent(evt),
        controller.signal
      )
      setWorkspace(res)
      setSearchParams({ v: String(res.version.version_num) })
      setLastAnswer({ text: res.answer, mutated: true })
      setScaleExplanation({ bottleneck: res.bottleneck, addedOrChanged: res.added_or_changed })
      showToast(`Scale plan created → v${res.version.version_num}`)
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setActionError("Scale plan cancelled.")
      } else {
        setActionError(err instanceof Error ? err.message : "Scale plan failed")
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setRefining(false)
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
        <div className="h-6 w-72 animate-pulse rounded bg-muted/50" />
        <div className="h-9 w-full animate-pulse rounded bg-muted/40" />
        <div className="h-[460px] animate-pulse rounded-xl border bg-muted/30" />
      </div>
    )
  }

  if (error || !workspace) {
    return (
      <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
        <p>{error || "Project not found"}</p>
        <Button
          type="button"
          size="xs"
          variant="outline"
          className="mt-3"
          onClick={() => void reload()}
        >
          Retry
        </Button>
      </div>
    )
  }

  if (!optionKey || !activeOption) {
    return (
      <div className="rounded-xl border p-6 text-sm">
        Unknown view &ldquo;{option}&rdquo;.{" "}
        <Link to={`/projects/${workspace.project.id}`} className="underline">
          Return to overview
        </Link>
        .
      </div>
    )
  }

  const vNum = workspace.version.version_num

  return (
    <div className="space-y-4">
      {/* Breadcrumbs + Version Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
        >
          <Link to="/" className="hover:text-foreground hover:underline">
            Projects
          </Link>
          <span>/</span>
          <Link
            to={`/projects/${workspace.project.id}?v=${vNum}`}
            className="hover:text-foreground hover:underline"
          >
            {workspace.project.title}
          </Link>
          <span>/</span>
          <span className="font-medium text-foreground">{activeOption.label}</span>
        </nav>

        <div className="flex items-center gap-2">
          <Badge variant="secondary">v{vNum}</Badge>
          <Select value={String(vNum)} onValueChange={handleVersionChange}>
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
        </div>
      </div>

      {/* Quick Option Switcher */}
      <div className="flex flex-wrap gap-1.5 border-b pb-3">
        {PROJECT_OPTIONS.map((opt) => (
          <Button
            key={opt.key}
            type="button"
            size="xs"
            variant={opt.key === optionKey ? "default" : "outline"}
            onClick={() => navigate(`/projects/${workspace.project.id}/${opt.key}?v=${vNum}`)}
          >
            {opt.label}
          </Button>
        ))}
      </div>

      {hasUnsavedDocEdits ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" />
            <span>
              You have unsaved document edits. Local edits are <strong>not saved to the server</strong>—download <code>.md</code> before leaving.
            </span>
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => setMarkdownDraft(workspace.artifacts.markdown_doc)}
          >
            Discard Edits
          </Button>
        </div>
      ) : null}

      {actionError ? (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive">
          {actionError}
        </div>
      ) : null}

      {/* Full-width Option Body */}
      {optionKey === "design-doc" ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
            <CardTitle className="text-base">Design Doc</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              {(["preview", "edit", "split"] as const).map((mode) => (
                <Button
                  key={mode}
                  type="button"
                  size="xs"
                  variant={docMode === mode ? "secondary" : "outline"}
                  onClick={() => setDocMode(mode)}
                >
                  {mode.charAt(0).toUpperCase() + mode.slice(1)}
                </Button>
              ))}
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void copyText(markdownDraft, "Design Doc Markdown")}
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
                  showToast("Downloaded Markdown document")
                }}
              >
                <Download className="size-3" />
                Download .md
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-4">
            <div className={docMode === "split" ? "grid grid-cols-1 gap-4 xl:grid-cols-2" : ""}>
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
                    className="min-h-[540px] resize-y rounded-none border-0 font-mono text-xs focus-visible:ring-0"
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

      {optionKey === "hld" ? (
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
      ) : null}

      {optionKey === "sequence" ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
            <CardTitle className="text-base">Sequence Flows (LLD)</CardTitle>
            <div className="flex flex-wrap gap-1.5">
              {workspace.artifacts.sequence_diagrams.map((flow, idx) => (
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

      {optionKey === "database" ? (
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
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
              <CardTitle className="text-base">PostgreSQL DDL</CardTitle>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void copyText(workspace.artifacts.sql_ddl, "SQL DDL")}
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
                      workspace.artifacts.sql_ddl,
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
                content={`\`\`\`sql\n${workspace.artifacts.sql_ddl}\n\`\`\``}
                compact
                typesetClassName="typeset-docs max-w-none"
              />
            </CardContent>
          </Card>
        </div>
      ) : null}

      {optionKey === "api-spec" ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
            <CardTitle className="text-base">OpenAPI 3.1 Specification</CardTitle>
            <div className="flex gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void copyText(workspace.artifacts.openapi_yaml, "OpenAPI YAML")}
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
                    workspace.artifacts.openapi_yaml,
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
              content={`\`\`\`yaml\n${workspace.artifacts.openapi_yaml}\n\`\`\``}
              compact
              typesetClassName="typeset-docs max-w-none"
            />
          </CardContent>
        </Card>
      ) : null}

      {optionKey === "assumptions" ? (
        <AssumptionsTable
          scale={workspace.version.scale_metrics}
          operations={
            Array.isArray(workspace.version.arch_spec?.operations)
              ? (workspace.version.arch_spec.operations as OperationSpec[])
              : []
          }
          saving={savingAssumptions}
          onSave={async (payload) => {
            setSavingAssumptions(true)
            setActionError(null)
            try {
              const updated = await updateAssumptions(workspace.project.id, {
                ...payload,
                base_version_num: vNum,
              })
              setWorkspace(updated)
              setSearchParams({ v: String(updated.version.version_num) })
              showToast(`Recalculated → v${updated.version.version_num}`)
            } catch (err) {
              setActionError(err instanceof Error ? err.message : "Failed to save assumptions")
            } finally {
              setSavingAssumptions(false)
            }
          }}
        />
      ) : null}

      {optionKey === "refine" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="border-b pb-3">
              <CardTitle className="text-base">Refine or Critique (Base: v{vNum})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 p-4">
              <form onSubmit={(e) => void handleRefine(e)} className="space-y-3">
                <Textarea
                  aria-label="Refinement query"
                  value={refineQuery}
                  onChange={(e) => setRefineQuery(e.target.value)}
                  rows={4}
                  placeholder="Ask a question or request a change (e.g. 'Add Redis cache' or 'What is the SPOF?')..."
                  className="text-sm"
                />
                <Button type="submit" disabled={refining || !refineQuery.trim()}>
                  <Send className="size-3.5" />
                  {refining ? "Applying..." : "Apply / Ask"}
                </Button>
              </form>

              <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/20 p-3">
                <span className="text-xs font-medium">Plan for Scale:</span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={refining}
                  onClick={() => void handlePlanScale({ multiplier: 10 })}
                >
                  10x
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={refining}
                  onClick={() => void handlePlanScale({ multiplier: 100 })}
                >
                  100x
                </Button>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    aria-label="Custom target DAU"
                    placeholder="Custom DAU"
                    value={customScaleDau}
                    onChange={(e) => setCustomScaleDau(e.target.value)}
                    className="h-7 w-28 rounded-md border bg-background px-2 text-xs"
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    disabled={refining || !Number(customScaleDau)}
                    onClick={() =>
                      void handlePlanScale({ target_dau: Math.max(1, Number(customScaleDau)) })
                    }
                  >
                    Scale to DAU
                  </Button>
                </div>
              </div>

              {scaleExplanation ? (
                <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-xs">
                  <div className="font-semibold">Bottleneck: {scaleExplanation.bottleneck}</div>
                  <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                    {scaleExplanation.addedOrChanged.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {lastAnswer ? (
                <div className="space-y-1.5 rounded-md border bg-muted/40 p-3 text-xs">
                  <Badge variant={lastAnswer.mutated ? "default" : "outline"}>
                    {lastAnswer.mutated
                      ? `Updated → v${workspace.version.version_num}`
                      : "Q&A (No Spec Mutation)"}
                  </Badge>
                  <p className="leading-relaxed text-foreground">{lastAnswer.text}</p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <StreamLogPanel
            stages={stages}
            isStreaming={refining}
            onCancel={() => abortRef.current?.abort()}
            onClear={clearLogs}
            onCopy={() => showToast("Copied stream logs")}
          />
        </div>
      ) : null}

      {optionKey === "versions" ? (
        <Card>
          <CardHeader className="border-b pb-3">
            <CardTitle className="text-base">Version History</CardTitle>
          </CardHeader>
          <CardContent className="divide-y p-0">
            {[...workspace.versions].reverse().map((v) => {
              const parent = workspace.versions.find((p) => p.id === v.parent_version_id)
              return (
                <div
                  key={v.id}
                  className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={v.version_num === vNum ? "default" : "secondary"}>
                        v{v.version_num}
                      </Badge>
                      <span className="text-sm font-medium">{v.change_summary}</span>
                      {parent ? (
                        <span className="text-xs text-muted-foreground">
                          from v{parent.version_num}
                        </span>
                      ) : null}
                    </div>
                    {v.user_prompt ? (
                      <p className="text-xs text-muted-foreground">{v.user_prompt}</p>
                    ) : null}
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(v.created_at).toLocaleString()}
                    </p>
                  </div>

                  <Link to={`/projects/${workspace.project.id}?v=${v.version_num}`}>
                    <Button type="button" size="xs" variant="outline">
                      Open v{v.version_num}
                    </Button>
                  </Link>
                </div>
              )
            })}
          </CardContent>
        </Card>
      ) : null}

      <Dialog
        open={blocker.state === "blocked"}
        onOpenChange={(open) => {
          if (!open && blocker.state === "blocked") blocker.reset()
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Leave with unsaved document edits?</DialogTitle>
            <DialogDescription>
              Your edits to the Design Doc are only in your browser and are{" "}
              <strong>not saved to the server</strong>. Leaving now will discard them.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => blocker.state === "blocked" && blocker.reset()}
            >
              Stay on Page
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (workspace) {
                  setMarkdownDraft(workspace.artifacts.markdown_doc)
                  setDiscardPending(true)
                } else if (blocker.state === "blocked") {
                  blocker.proceed()
                }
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
