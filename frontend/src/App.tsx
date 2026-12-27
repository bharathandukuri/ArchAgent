import * as React from "react"
import {
  AlertCircle,
  Cpu,
  Database,
  Download,
  GitBranch,
  Layers,
  Moon,
  Send,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Wrench,
} from "lucide-react"

import { MarkdownPreview, toggleTaskAtLine } from "@/components/markdown-preview"
import {
  LinkDialog,
  MarkdownStatusBar,
  MarkdownToolbar,
  useTextareaMarkdownAdapter,
} from "@/components/markdown-toolbar"
import { MermaidRenderer } from "@/components/mermaid-renderer"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { TooltipProvider } from "@/components/ui/tooltip"
import { StreamLogPanel } from "@/components/StreamLogPanel"
import { useStreamLogs } from "@/hooks/useStreamLogs"
import {
  fetchHealth,
  generateProjectStream,
  getProject,
  getProjectVersion,
  listProjects,
  refineProjectStream,
  repairMermaid,
} from "@/lib/api"
import type {
  HealthStatus,
  ProjectSummary,
  ProjectWorkspaceResponse,
  ScaleMetrics,
} from "@/types/arch"

const PRESETS = [
  {
    label: "URL Shortener",
    prompt:
      "Design a high-throughput URL shortener with custom aliases and click analytics for 1M DAU, 1,500 avg RPS, 6,000 peak RPS, 100:1 read/write ratio, 2 KB payload, 5 year retention, p99 < 80 ms, 99.95% availability.",
  },
  {
    label: "Realtime Chat",
    prompt:
      "Design a multi-workspace realtime team chat platform with channels, presence, and message search for 250k DAU, 2,000 avg RPS, 8,000 peak RPS, 10:1 read/write ratio, 4 KB payload, 3 year retention, p99 < 120 ms, 99.9% availability.",
  },
  {
    label: "Checkout & Payments",
    prompt:
      "Design an idempotent e-commerce order and payment processing backend with inventory reservation and webhook delivery for 500k DAU, 400 avg RPS, 2,500 peak RPS, 5:1 read/write ratio, 8 KB payload, 7 year retention, p99 < 200 ms, 99.99% availability.",
  },
]

const DEFAULT_SCALE: ScaleMetrics = {
  dau: 100000,
  avg_rps: 200,
  peak_rps: 800,
  read_write_ratio: "20:1",
  avg_payload_kb: 2,
  retention_years: 5,
  p99_latency_ms: 150,
  availability_sla: "99.9%",
  assumed_fields: [],
}

function downloadTextFile(filename: string, content: string, mime = "text/plain") {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function App() {
  const [dark, setDark] = React.useState(false)
  const [health, setHealth] = React.useState<HealthStatus | null>(null)
  const [projects, setProjects] = React.useState<ProjectSummary[]>([])
  const [workspace, setWorkspace] = React.useState<ProjectWorkspaceResponse | null>(null)

  const [prompt, setPrompt] = React.useState("")
  const [useScaleOverrides, setUseScaleOverrides] = React.useState(false)
  const [scaleForm, setScaleForm] = React.useState<ScaleMetrics>(DEFAULT_SCALE)

  const [generating, setGenerating] = React.useState(false)
  const [progressStage, setProgressStage] = React.useState<string>("")
  const [progressMsg, setProgressMsg] = React.useState<string>("")
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)

  const [refineQuery, setRefineQuery] = React.useState("")
  const [refining, setRefining] = React.useState(false)
  const [lastAnswer, setLastAnswer] = React.useState<{ text: string; mutated: boolean } | null>(null)
  const { stages, applyEvent, clear: clearLogs } = useStreamLogs()
  const abortRef = React.useRef<AbortController | null>(null)

  const [docMode, setDocMode] = React.useState<"preview" | "edit" | "split">("preview")
  const [markdownDraft, setMarkdownDraft] = React.useState("")
  const [linkDialogOpen, setLinkDialogOpen] = React.useState(false)

  const [hldCode, setHldCode] = React.useState("")
  const [erdCode, setErdCode] = React.useState("")
  const [seqIndex, setSeqIndex] = React.useState(0)
  const [seqCodes, setSeqCodes] = React.useState<string[]>([])
  const [repairingKey, setRepairingKey] = React.useState<string | null>(null)

  const editorRef = React.useRef<HTMLTextAreaElement>(null)
  const { adapter, stats, onChange: handleMarkdownChange, textareaProps } =
    useTextareaMarkdownAdapter({
      ref: editorRef,
      value: markdownDraft,
      onChange: setMarkdownDraft,
      onOpenLink: () => setLinkDialogOpen(true),
    })

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", dark)
  }, [dark])

  const syncWorkspaceState = React.useCallback((ws: ProjectWorkspaceResponse) => {
    setWorkspace(ws)
    setMarkdownDraft(ws.artifacts.markdown_doc)
    setHldCode(ws.artifacts.hld_mermaid)
    setErdCode(ws.artifacts.erd_mermaid)
    setSeqCodes(ws.artifacts.sequence_diagrams.map((s) => s.code))
    setSeqIndex(0)
  }, [])

  React.useEffect(() => {
    void fetchHealth()
      .then(setHealth)
      .catch(() => null)
    void listProjects()
      .then(setProjects)
      .catch(() => null)
  }, [])

  const handleCancelStream = React.useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!prompt.trim() || generating) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setGenerating(true)
    setErrorMsg(null)
    setLastAnswer(null)
    clearLogs()
    setProgressStage("scope")
    setProgressMsg("Connecting to local Ollama pipeline...")

    try {
      const ws = await generateProjectStream(
        {
          prompt: prompt.trim(),
          scale_overrides: useScaleOverrides ? scaleForm : null,
        },
        (evt) => {
          applyEvent(evt)
          if (evt.type === "stage_start" || evt.type === "retry") {
            setProgressStage(evt.stage)
            if (evt.message) setProgressMsg(evt.message)
          }
        },
        controller.signal
      )
      syncWorkspaceState(ws)
      setProjects((prev) => [ws.project, ...prev.filter((p) => p.id !== ws.project.id)])
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setErrorMsg("Generation cancelled.")
      } else {
        setErrorMsg(err instanceof Error ? err.message : "Failed to generate architecture")
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setGenerating(false)
      setProgressStage("")
      setProgressMsg("")
    }
  }

  const handleSelectProject = async (projectId: string) => {
    setErrorMsg(null)
    setLastAnswer(null)
    try {
      const ws = await getProject(projectId)
      syncWorkspaceState(ws)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load project")
    }
  }

  const handleSelectVersion = async (versionStr: string) => {
    if (!workspace) return
    const vNum = Number(versionStr)
    if (!Number.isFinite(vNum)) return
    setErrorMsg(null)
    try {
      const ws = await getProjectVersion(workspace.project.id, vNum)
      syncWorkspaceState(ws)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load version")
    }
  }

  const handleRefine = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!workspace || !refineQuery.trim() || refining) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setRefining(true)
    setErrorMsg(null)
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
        syncWorkspaceState(res)
        setProjects((prev) =>
          prev.map((p) => (p.id === res.project.id ? res.project : p))
        )
      }
      setRefineQuery("")
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setErrorMsg("Refinement cancelled.")
      } else {
        setErrorMsg(err instanceof Error ? err.message : "Refinement failed")
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setRefining(false)
    }
  }

  const handleRepairMermaid = async (
    target: "hld" | "erd" | "seq",
    code: string,
    errText: string
  ) => {
    setRepairingKey(target)
    try {
      const repaired = await repairMermaid(code, errText)
      if (target === "hld") setHldCode(repaired)
      else if (target === "erd") setErdCode(repaired)
      else {
        setSeqCodes((prev) => prev.map((c, idx) => (idx === seqIndex ? repaired : c)))
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Mermaid repair failed")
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

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-background text-foreground">
        {/* Top Header */}
        <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
          <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Layers className="size-4" />
              </div>
              <div>
                <h1 className="text-sm font-semibold tracking-tight">ArchAgent Studio</h1>
                <p className="text-xs text-muted-foreground">
                  Local LLM Software Architecture Generator
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {health ? (
                <>
                  <Badge variant={health.db === "ok" ? "secondary" : "destructive"} className="gap-1">
                    <Database className="size-3" />
                    Postgres: {health.db}
                  </Badge>
                  <Badge
                    variant={health.ollama === "ok" ? "secondary" : "outline"}
                    className="gap-1"
                  >
                    <Cpu className="size-3" />
                    {health.ollama_model} ({health.ollama})
                  </Badge>
                </>
              ) : null}

              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Toggle theme"
                onClick={() => setDark((d) => !d)}
              >
                {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </Button>
            </div>
          </div>
        </header>

        {/* Main Studio Grid */}
        <main className="mx-auto grid max-w-[1600px] grid-cols-1 gap-4 p-4 lg:grid-cols-12">
          {/* Left Panel: Intake, Scale & Iterative Refinement */}
          <div className="space-y-4 lg:col-span-4">
            {projects.length > 0 ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Saved Projects</CardTitle>
                </CardHeader>
                <CardContent>
                  <Select
                    value={workspace?.project.id ?? ""}
                    onValueChange={(val) => {
                      if (val) void handleSelectProject(val)
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select an existing project..." />
                    </SelectTrigger>
                    <SelectContent>
                      {projects.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.title} (v{p.latest_version_num})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Sparkles className="size-4" />
                  Requirements & Scale
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={(e) => void handleGenerate(e)} className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {PRESETS.map((preset) => (
                      <Button
                        key={preset.label}
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => setPrompt(preset.prompt)}
                      >
                        {preset.label}
                      </Button>
                    ))}
                  </div>

                  <Textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    rows={4}
                    placeholder="Describe the system, users, scale numbers (DAU, RPS, latency SLO, retention)..."
                    className="resize-y text-sm"
                  />

                  <div className="flex items-center justify-between">
                    <Button
                      type="button"
                      size="xs"
                      variant={useScaleOverrides ? "secondary" : "ghost"}
                      onClick={() => setUseScaleOverrides((v) => !v)}
                    >
                      <SlidersHorizontal className="size-3.5" />
                      {useScaleOverrides ? "Using Custom Scale Numbers" : "Override Scale Numbers"}
                    </Button>
                  </div>

                  {useScaleOverrides ? (
                    <div className="grid grid-cols-2 gap-2 rounded-md border p-2.5 text-xs">
                      <div>
                        <Label className="text-xs">DAU</Label>
                        <Input
                          type="number"
                          value={scaleForm.dau}
                          onChange={(e) =>
                            setScaleForm((s) => ({ ...s, dau: Number(e.target.value) || 1 }))
                          }
                          className="h-7 text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-xs">Avg / Peak RPS</Label>
                        <div className="flex gap-1">
                          <Input
                            type="number"
                            value={scaleForm.avg_rps}
                            onChange={(e) =>
                              setScaleForm((s) => ({ ...s, avg_rps: Number(e.target.value) || 1 }))
                            }
                            className="h-7 text-xs"
                          />
                          <Input
                            type="number"
                            value={scaleForm.peak_rps}
                            onChange={(e) =>
                              setScaleForm((s) => ({ ...s, peak_rps: Number(e.target.value) || 1 }))
                            }
                            className="h-7 text-xs"
                          />
                        </div>
                      </div>
                      <div>
                        <Label className="text-xs">Read:Write</Label>
                        <Input
                          value={scaleForm.read_write_ratio}
                          onChange={(e) =>
                            setScaleForm((s) => ({ ...s, read_write_ratio: e.target.value }))
                          }
                          className="h-7 text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-xs">Retention (yrs)</Label>
                        <Input
                          type="number"
                          value={scaleForm.retention_years}
                          onChange={(e) =>
                            setScaleForm((s) => ({
                              ...s,
                              retention_years: Number(e.target.value) || 1,
                            }))
                          }
                          className="h-7 text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-xs">p99 Latency (ms)</Label>
                        <Input
                          type="number"
                          value={scaleForm.p99_latency_ms}
                          onChange={(e) =>
                            setScaleForm((s) => ({
                              ...s,
                              p99_latency_ms: Number(e.target.value) || 10,
                            }))
                          }
                          className="h-7 text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-xs">Availability SLA</Label>
                        <Input
                          value={scaleForm.availability_sla}
                          onChange={(e) =>
                            setScaleForm((s) => ({ ...s, availability_sla: e.target.value }))
                          }
                          className="h-7 text-xs"
                        />
                      </div>
                    </div>
                  ) : null}

                  <Button type="submit" className="w-full" disabled={generating || !prompt.trim()}>
                    {generating ? (
                      <>
                        <Spinner className="size-4" />
                        Generating ({progressStage || "working"})...
                      </>
                    ) : (
                      <>
                        <Sparkles className="size-4" />
                        Generate Architecture
                      </>
                    )}
                  </Button>

                  {generating && progressMsg ? (
                    <p className="rounded-md bg-muted px-2.5 py-2 text-xs text-muted-foreground">
                      {progressMsg}
                    </p>
                  ) : null}
                </form>
              </CardContent>
            </Card>

            {workspace ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <GitBranch className="size-4" />
                    Refine or Critique (v{workspace.version.version_num})
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <form onSubmit={(e) => void handleRefine(e)} className="space-y-2">
                    <Textarea
                      value={refineQuery}
                      onChange={(e) => setRefineQuery(e.target.value)}
                      rows={3}
                      placeholder="Ask a question or request a change (e.g. 'Add Redis cache' or 'What is the SPOF?')..."
                      className="text-sm"
                    />
                    <Button
                      type="submit"
                      variant="secondary"
                      className="w-full"
                      disabled={refining || !refineQuery.trim()}
                    >
                      <Send className="size-3.5" />
                      {refining ? "Applying..." : "Apply / Ask"}
                    </Button>
                  </form>

                  {lastAnswer ? (
                    <div className="space-y-1.5 rounded-md border bg-muted/40 p-2.5 text-xs">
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
            ) : null}

            <StreamLogPanel
              stages={stages}
              isStreaming={generating || refining}
              onCancel={handleCancelStream}
              onClear={clearLogs}
            />

            {errorMsg ? (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            ) : null}
          </div>

          {/* Right Panel: Interactive Artifacts Workspace */}
          <div className="lg:col-span-8">
            {!workspace ? (
              <Card className="flex min-h-[540px] flex-col items-center justify-center p-8 text-center">
                <Layers className="mb-3 size-10 text-muted-foreground/60" />
                <h2 className="text-base font-semibold">No Architecture Loaded</h2>
                <p className="mt-1 max-w-md text-xs text-muted-foreground">
                  Enter requirements with scale numbers on the left (or pick a preset) to generate
                  HLD, Sequence Flows, PostgreSQL ERD/DDL, OpenAPI 3.1, and an interactive Design
                  Doc.
                </p>
              </Card>
            ) : (
              <Card className="overflow-hidden">
                <CardHeader className="flex flex-col gap-3 border-b pb-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base">{workspace.project.title}</CardTitle>
                      <Badge variant="secondary">v{workspace.version.version_num}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {workspace.version.change_summary}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={String(workspace.version.version_num)}
                      onValueChange={(v) => {
                        if (v) void handleSelectVersion(v)
                      }}
                    >
                      <SelectTrigger className="h-8 w-[140px] text-xs">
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

                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        downloadTextFile(
                          `${workspace.project.slug}-v${workspace.version.version_num}.md`,
                          markdownDraft,
                          "text/markdown"
                        )
                      }
                    >
                      <Download className="size-3" />
                      .md
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        downloadTextFile(
                          `${workspace.project.slug}-v${workspace.version.version_num}.sql`,
                          workspace.artifacts.sql_ddl,
                          "text/sql"
                        )
                      }
                    >
                      <Download className="size-3" />
                      .sql
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        downloadTextFile(
                          `${workspace.project.slug}-openapi.yaml`,
                          workspace.artifacts.openapi_yaml,
                          "application/yaml"
                        )
                      }
                    >
                      <Download className="size-3" />
                      OpenAPI
                    </Button>
                  </div>
                </CardHeader>

                <CardContent className="p-4">
                  <Tabs defaultValue="doc" className="w-full">
                    <TabsList className="mb-3 flex w-full flex-wrap justify-start">
                      <TabsTrigger value="doc">Design Doc</TabsTrigger>
                      <TabsTrigger value="hld">HLD</TabsTrigger>
                      <TabsTrigger value="lld">Sequence (LLD)</TabsTrigger>
                      <TabsTrigger value="erd">Database (ERD &amp; SQL)</TabsTrigger>
                      <TabsTrigger value="api">API Spec</TabsTrigger>
                    </TabsList>

                    {/* Tab 1: Design Doc (MarkdownPreview + MarkdownToolbar) */}
                    <TabsContent value="doc" className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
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
                        </div>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => setMarkdownDraft(workspace.artifacts.markdown_doc)}
                        >
                          Reset to Compiled
                        </Button>
                      </div>

                      <div
                        className={
                          docMode === "split"
                            ? "grid grid-cols-1 gap-3 xl:grid-cols-2"
                            : "space-y-3"
                        }
                      >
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
                              className="min-h-[480px] resize-y rounded-none border-0 font-mono text-xs focus-visible:ring-0"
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
                          <div className="max-h-[640px] overflow-auto rounded-lg border bg-background">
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
                    </TabsContent>

                    {/* Tab 2: HLD Mermaid */}
                    <TabsContent value="hld">
                      <MermaidRenderer
                        code={hldCode}
                        downloadName="hld-diagram"
                        renderError={renderMermaidErrorSlot("hld", hldCode)}
                      />
                    </TabsContent>

                    {/* Tab 3: Sequence Flows (LLD) */}
                    <TabsContent value="lld" className="space-y-3">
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
                      {seqCodes[seqIndex] ? (
                        <MermaidRenderer
                          code={seqCodes[seqIndex]}
                          downloadName={`sequence-${seqIndex + 1}`}
                          renderError={renderMermaidErrorSlot("seq", seqCodes[seqIndex])}
                        />
                      ) : null}
                    </TabsContent>

                    {/* Tab 4: Database ERD + Postgres DDL */}
                    <TabsContent value="erd" className="space-y-4">
                      <MermaidRenderer
                        code={erdCode}
                        downloadName="erd-diagram"
                        renderError={renderMermaidErrorSlot("erd", erdCode)}
                      />
                      <div className="overflow-hidden rounded-lg border">
                        <MarkdownPreview
                          content={`\`\`\`sql\n${workspace.artifacts.sql_ddl}\n\`\`\``}
                          compact
                          typesetClassName="typeset-docs max-w-none"
                        />
                      </div>
                    </TabsContent>

                    {/* Tab 5: OpenAPI 3.1 Spec */}
                    <TabsContent value="api">
                      <div className="overflow-hidden rounded-lg border">
                        <MarkdownPreview
                          content={`\`\`\`yaml\n${workspace.artifacts.openapi_yaml}\n\`\`\``}
                          compact
                          typesetClassName="typeset-docs max-w-none"
                        />
                      </div>
                    </TabsContent>
                  </Tabs>
                </CardContent>
              </Card>
            )}
          </div>
        </main>
      </div>
    </TooltipProvider>
  )
}

export default App
