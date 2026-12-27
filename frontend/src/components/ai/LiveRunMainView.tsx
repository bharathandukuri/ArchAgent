import * as React from "react"
import { CircleDashedIcon, LoaderCircleIcon, RefreshCwIcon, SquareIcon } from "lucide-react"

import { AGENT_LABELS, PIPELINE_STEPS } from "@/components/ai/agentLabels"
import { AgentTraceRow } from "@/components/ai/AgentTraceRow"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Trace, TraceDescription, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace"
import { useRunStreamSnapshot, type RunStreamStore } from "@/hooks/useRunStreamStore"

export interface LiveRunMainViewProps {
  streamStore: RunStreamStore
  onCancel: () => void
  onRetry?: () => void
}

export function LiveRunMainView({ streamStore, onCancel, onRetry }: LiveRunMainViewProps) {
  const snap = useRunStreamSnapshot(streamStore)
  const [nowMs, setNowMs] = React.useState(() => Date.now())
  const [openOverrides, setOpenOverrides] = React.useState<Record<string, boolean>>({})

  React.useEffect(() => {
    if (!snap.isRunning) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 200)
    return () => window.clearInterval(timer)
  }, [snap.isRunning])

  React.useEffect(() => {
    if (snap.stages.length === 0) setOpenOverrides({})
  }, [snap.stages.length])

  const canRetry =
    !snap.isRunning &&
    onRetry &&
    (snap.status === "failed" || snap.status === "interrupted" || snap.status === "cancelled")

  const startedKeys = new Set(snap.stages.map((s) => s.agent || s.stage))
  const pendingSteps = snap.isRunning
    ? PIPELINE_STEPS.filter((step) => !startedKeys.has(step.agent))
    : []

  const activeLabel = snap.currentAgent ? AGENT_LABELS[snap.currentAgent] ?? snap.currentAgent : null

  return (
    <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight">
              {snap.isRunning
                ? "Generating Architecture"
                : snap.status === "failed"
                  ? "Generation Failed"
                  : snap.status === "interrupted"
                    ? "Run Interrupted"
                    : "Run Status"}
            </h2>
            {snap.isRunning && activeLabel ? (
              <Badge variant="secondary" className="text-xs">
                Running {activeLabel}
              </Badge>
            ) : null}
            <Badge variant="outline" className="font-mono text-xs">
              {snap.progress}%
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Live agent trace — stays running in the background if you navigate away.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {snap.isRunning ? (
            <Button type="button" size="sm" variant="destructive" onClick={onCancel}>
              <SquareIcon className="size-3.5" />
              Cancel
            </Button>
          ) : null}
          {canRetry ? (
            <Button type="button" size="sm" variant="default" onClick={onRetry}>
              <RefreshCwIcon className="size-3.5" />
              Retry
            </Button>
          ) : null}
        </div>
      </div>

      <Progress value={snap.progress} className="h-1.5" />

      {snap.errorMessage ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {snap.errorMessage}
        </div>
      ) : null}

      {snap.stages.length === 0 && snap.isRunning ? (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/20 p-4 text-xs text-muted-foreground">
          <LoaderCircleIcon className="size-4 animate-spin text-primary" />
          <span>Queued — waiting for worker to start...</span>
        </div>
      ) : null}

      <Trace className="gap-2.5">
        {snap.stages.map((stage) => {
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
              codeMaxHeightClass="max-h-72"
            />
          )
        })}

        {pendingSteps.map((step) => (
          <TraceLine key={step.agent} status="pending" className="text-xs">
            <TraceIcon>
              <CircleDashedIcon className="text-muted-foreground" />
            </TraceIcon>
            <TraceTitle>{step.label}</TraceTitle>
            <TraceDescription className="font-mono text-[11px]">pending</TraceDescription>
          </TraceLine>
        ))}
      </Trace>
    </div>
  )
}
