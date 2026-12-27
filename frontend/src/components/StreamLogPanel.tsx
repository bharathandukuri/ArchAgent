import * as React from "react"
import { ChevronDown, ChevronRight, Copy, Eraser, Square, Terminal } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { formatLogsAsText } from "@/hooks/useStreamLogs"
import type { StageLog } from "@/types/arch"

export interface StreamLogPanelProps {
  stages: StageLog[]
  isStreaming: boolean
  compact?: boolean
  onCancel?: () => void
  onClear: () => void
  onCopy?: (text: string) => void
}

const STAGE_LABELS: Record<string, string> = {
  scope: "1. Scope & Numbers",
  operations: "2. Operations & Workload",
  hld: "3. High-Level Design (HLD)",
  erd: "4. Database Schema (ERD)",
  lld: "5. Sequence Flows (LLD)",
  api: "6. API Specification",
  narrative: "7. Trade-offs & Risks",
  compiling: "8. Compile Artifacts",
  refine: "Refine / Critique",
  scale_plan: "Plan for Scale",
  system: "System",
}

function formatElapsed(stage: StageLog, nowMs: number): string {
  if (stage.durationMs !== undefined) {
    return `${(stage.durationMs / 1000).toFixed(1)}s`
  }
  const end = stage.endedAtMs ?? nowMs
  return `${Math.max(0, (end - stage.startedAtMs) / 1000).toFixed(1)}s`
}

export function StreamLogPanel({
  stages,
  isStreaming,
  compact = false,
  onCancel,
  onClear,
  onCopy,
}: StreamLogPanelProps) {
  const [expanded, setExpanded] = React.useState(!compact)
  const [collapsed, setCollapsed] = React.useState<Record<string, boolean>>({})
  const [nowMs, setNowMs] = React.useState(() => Date.now())
  const [autoScroll, setAutoScroll] = React.useState(true)
  const [copied, setCopied] = React.useState(false)
  const scrollRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    setExpanded(!compact)
  }, [compact])

  React.useEffect(() => {
    if (!isStreaming) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 200)
    return () => window.clearInterval(timer)
  }, [isStreaming])

  React.useEffect(() => {
    const el = scrollRef.current
    if (!el || !autoScroll) return
    el.scrollTop = el.scrollHeight
  }, [stages, autoScroll])

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 24
    setAutoScroll(nearBottom)
  }

  const handleCopy = async () => {
    const text = formatLogsAsText(stages)
    try {
      await navigator.clipboard?.writeText(text)
    } catch {
      // clipboard unavailable in non-secure / headless contexts
    }
    setCopied(true)
    onCopy?.(text)
    window.setTimeout(() => setCopied(false), 1500)
  }

  if (stages.length === 0 && !isStreaming) {
    return null
  }

  const latestStage = stages[stages.length - 1]
  const doneCount = stages.filter((s) => s.status === "done").length
  const totalElapsedMs = stages.reduce((acc, s) => {
    if (s.durationMs !== undefined) return acc + s.durationMs
    return acc + Math.max(0, (s.endedAtMs ?? nowMs) - s.startedAtMs)
  }, 0)

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs"
        >
          {expanded ? (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <Terminal className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium">
            {latestStage
              ? STAGE_LABELS[latestStage.stage] ?? latestStage.stage
              : "Starting LLM pipeline..."}
          </span>
          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
            {stages.length > 0 ? `${doneCount}/${stages.length}` : "0/0"} ·{" "}
            {(totalElapsedMs / 1000).toFixed(1)}s
          </span>
          <Badge
            variant={
              latestStage?.status === "error"
                ? "destructive"
                : isStreaming
                  ? "outline"
                  : "secondary"
            }
            className="shrink-0 text-[10px]"
          >
            {isStreaming ? latestStage?.status ?? "running" : latestStage?.status ?? "done"}
          </Badge>
        </button>

        <div className="flex items-center gap-1.5">
          {isStreaming && onCancel ? (
            <Button type="button" size="xs" variant="destructive" onClick={onCancel}>
              <Square className="size-3" />
              Cancel
            </Button>
          ) : null}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "Hide logs" : "Raw output"}
          </Button>
        </div>
      </div>

      {expanded ? (
        <>
          <CardHeader className="flex flex-row items-center justify-between gap-2 border-t border-b py-2">
            <CardTitle className="flex items-center gap-2 text-xs">
              LLM Stream Logs
            </CardTitle>

            <div className="flex flex-wrap items-center gap-1.5">
              {!autoScroll ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setAutoScroll(true)
                    if (scrollRef.current) {
                      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
                    }
                  }}
                >
                  Follow
                </Button>
              ) : null}

              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={stages.length === 0}
                onClick={() => void handleCopy()}
              >
                <Copy className="size-3" />
                {copied ? "Copied" : "Copy"}
              </Button>

              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={stages.length === 0 || isStreaming}
                onClick={onClear}
              >
                <Eraser className="size-3" />
                Clear
              </Button>
            </div>
          </CardHeader>

          <CardContent className="p-0">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          data-testid="stream-log-scroll"
          className="max-h-[360px] space-y-2 overflow-y-auto p-3"
        >
          {stages.map((stage) => {
            const isCollapsed = collapsed[stage.id] ?? false
            return (
              <div key={stage.id} className="overflow-hidden rounded-md border bg-muted/20">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsed((prev) => ({ ...prev, [stage.id]: !isCollapsed }))
                  }
                  aria-expanded={!isCollapsed}
                  className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs font-medium hover:bg-muted/50"
                >
                  <span className="flex items-center gap-1.5">
                    {isCollapsed ? (
                      <ChevronRight className="size-3.5" />
                    ) : (
                      <ChevronDown className="size-3.5" />
                    )}
                    <span>{STAGE_LABELS[stage.stage] ?? stage.stage}</span>
                  </span>

                  <span className="flex flex-wrap items-center gap-1.5">
                    {stage.promptTokens !== undefined || stage.outputTokens !== undefined ? (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {stage.promptTokens ?? 0}in / {stage.outputTokens ?? 0}out
                      </span>
                    ) : null}
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {formatElapsed(stage, nowMs)}
                    </span>
                    <Badge
                      variant={
                        stage.status === "error"
                          ? "destructive"
                          : stage.status === "done"
                            ? "secondary"
                            : "outline"
                      }
                    >
                      {stage.status}
                    </Badge>
                  </span>
                </button>

                {!isCollapsed ? (
                  <div className="space-y-2 border-t bg-background px-2.5 py-2">
                    {stage.message ? (
                      <p className="text-[11px] text-muted-foreground">{stage.message}</p>
                    ) : null}

                    {stage.attempts.map((att) => (
                      <div
                        key={att.attempt}
                        className="space-y-1.5 rounded border bg-muted/20 p-2"
                      >
                        <div className="flex items-center justify-between text-[11px] font-medium">
                          <span>
                            Attempt {att.attempt}
                            {att.attempt > 1 ? " (Retry)" : ""}
                          </span>
                          <Badge
                            variant={
                              att.status === "failed"
                                ? "destructive"
                                : att.status === "done"
                                  ? "secondary"
                                  : "outline"
                            }
                          >
                            {att.status}
                          </Badge>
                        </div>

                        {att.rawOutput ? (
                          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded bg-muted/50 p-2 font-mono text-[11px]">
                            {att.rawOutput}
                          </pre>
                        ) : null}

                        {att.validationError ? (
                          <div className="rounded border border-destructive/40 bg-destructive/10 px-2 py-1 font-mono text-[11px] text-destructive">
                            {att.validationError}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      </CardContent>
        </>
      ) : null}
    </Card>
  )
}
