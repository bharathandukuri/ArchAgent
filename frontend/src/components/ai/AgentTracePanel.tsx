import * as React from "react"
import {
  CheckCircle2Icon,
  CopyIcon,
  EraserIcon,
  RefreshCwIcon,
  RouteIcon,
  SquareIcon,
} from "lucide-react"

import { AGENT_LABELS } from "@/components/ai/agentLabels"
import { AgentTraceRow } from "@/components/ai/AgentTraceRow"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace"
import { formatLogsAsText } from "@/hooks/useStreamLogs"
import type { ProjectStatus, StageLog } from "@/types/arch"

export interface AgentTracePanelProps {
  stages: StageLog[]
  isRunning: boolean
  runStatus?: ProjectStatus | null
  progress?: number
  currentAgent?: string | null
  failedAgent?: string | null
  errorMessage?: string | null
  planSteps?: string[]
  affectedAgents?: string[]
  onCancel?: () => void
  onRetry?: () => void
  onClear?: () => void
}

export function AgentTracePanel({
  stages,
  isRunning,
  runStatus,
  progress,
  currentAgent,
  failedAgent,
  errorMessage,
  planSteps = [],
  affectedAgents = [],
  onCancel,
  onRetry,
  onClear,
}: AgentTracePanelProps) {
  const [nowMs, setNowMs] = React.useState(() => Date.now())
  const [copied, setCopied] = React.useState(false)
  const [openOverrides, setOpenOverrides] = React.useState<Record<string, boolean>>({})

  React.useEffect(() => {
    if (stages.length === 0) setOpenOverrides({})
  }, [stages.length])

  React.useEffect(() => {
    if (!isRunning) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [isRunning])

  const computedProgress = React.useMemo(() => {
    if (typeof progress === "number" && progress > 0) return Math.min(100, progress)
    if (stages.length === 0) return 0
    const done = stages.filter((s) => s.status === "done").length
    return Math.round((done / Math.max(stages.length, 8)) * 100)
  }, [progress, stages])

  const canRetry =
    !isRunning &&
    onRetry &&
    (runStatus === "failed" || runStatus === "interrupted" || runStatus === "cancelled")

  if (stages.length === 0 && !isRunning && planSteps.length === 0 && !errorMessage && !canRetry) {
    return null
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(formatLogsAsText(stages))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // ignore clipboard errors
    }
  }

  const activeLabel = currentAgent ? AGENT_LABELS[currentAgent] ?? currentAgent : null

  return (
    <div className="space-y-3 border-t pt-3 text-sm">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium">
            <RouteIcon className="size-3.5 text-muted-foreground" />
            <span>
              {isRunning
                ? activeLabel
                  ? `Running ${activeLabel}`
                  : "Agent Run Active"
                : runStatus === "failed"
                  ? `Failed at ${failedAgent ? AGENT_LABELS[failedAgent] ?? failedAgent : "agent"}`
                  : runStatus === "interrupted"
                    ? "Interrupted by restart"
                    : runStatus === "cancelled"
                      ? "Cancelled"
                      : "Agent Trace"}
            </span>
            <Badge variant="outline" className="font-mono text-[10px]">
              {computedProgress}%
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isRunning && onCancel ? (
              <Button type="button" size="xs" variant="destructive" onClick={onCancel}>
                <SquareIcon className="size-3" />
                Cancel
              </Button>
            ) : null}
            {canRetry ? (
              <Button type="button" size="xs" variant="default" onClick={onRetry}>
                <RefreshCwIcon className="size-3" />
                {failedAgent
                  ? `Retry from ${AGENT_LABELS[failedAgent] ?? failedAgent}`
                  : "Retry Run"}
              </Button>
            ) : null}
            {stages.length > 0 ? (
              <Button type="button" size="xs" variant="ghost" onClick={() => void handleCopy()}>
                <CopyIcon className="size-3" />
                {copied ? "Copied" : "Copy"}
              </Button>
            ) : null}
            {stages.length > 0 && !isRunning && onClear ? (
              <Button type="button" size="xs" variant="ghost" onClick={onClear}>
                <EraserIcon className="size-3" />
                Clear
              </Button>
            ) : null}
          </div>
        </div>

        <Progress value={computedProgress} className="h-1.5" />

        {planSteps.length > 0 ? (
          <Trace className="rounded-md border bg-muted/20 p-2.5">
            <TraceLine>
              <TraceIcon>
                <RouteIcon />
              </TraceIcon>
              <TraceTitle className="text-xs font-medium text-foreground">
                Change Agent Plan
                {affectedAgents.length > 0
                  ? ` (${affectedAgents.map((a) => AGENT_LABELS[a] ?? a).join(", ")})`
                  : ""}
              </TraceTitle>
            </TraceLine>
            {planSteps.map((step, idx) => (
              <TraceLine key={`${step}-${idx}`} className="text-xs">
                <TraceIcon>
                  <CheckCircle2Icon className="size-3.5 text-primary" />
                </TraceIcon>
                <TraceTitle>{step}</TraceTitle>
              </TraceLine>
            ))}
          </Trace>
        ) : null}
      </div>

      {errorMessage ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
          {errorMessage}
        </div>
      ) : null}

      <Trace>
        {stages.map((stage) => {
          const isError = stage.status === "error"
          const isStepRunning = stage.status === "running" || stage.status === "retrying"
          const isExpanded = openOverrides[stage.id] ?? (isStepRunning || isError)
          return (
            <AgentTraceRow
              key={stage.id}
              stage={stage}
              nowMs={nowMs}
              open={isExpanded}
              onOpenChange={(nextOpen) =>
                setOpenOverrides((prev) => ({ ...prev, [stage.id]: nextOpen }))
              }
            />
          )
        })}
      </Trace>
    </div>
  )
}
