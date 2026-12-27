import * as React from "react"
import { LoaderCircleIcon, RefreshCwIcon, SquareIcon } from "lucide-react"

import { LiveRunAgentList } from "@/components/ai/LiveRunAgentList"
import { LiveRunStageCard } from "@/components/ai/LiveRunStageCard"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { useRunStreamSnapshot, type RunStreamStore } from "@/hooks/useRunStreamStore"

export interface LiveRunMainViewProps {
  streamStore: RunStreamStore
  onCancel: () => void
  onRetry?: () => void
}

export function LiveRunMainView({ streamStore, onCancel, onRetry }: LiveRunMainViewProps) {
  const snap = useRunStreamSnapshot(streamStore)
  const [nowMs, setNowMs] = React.useState(() => Date.now())
  const [selectedAgentKey, setSelectedAgentKey] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!snap.isRunning) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 200)
    return () => window.clearInterval(timer)
  }, [snap.isRunning])

  const liveStage =
    [...snap.stages].reverse().find((s) => s.status === "running" || s.status === "retrying") ??
    snap.stages[snap.stages.length - 1] ??
    null

  const activeStage =
    (selectedAgentKey
      ? [...snap.stages]
          .reverse()
          .find((s) => s.agent === selectedAgentKey || s.stage === selectedAgentKey)
      : null) ?? liveStage

  const canRetry =
    !snap.isRunning &&
    onRetry &&
    (snap.status === "failed" || snap.status === "interrupted" || snap.status === "cancelled")

  return (
    <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight">
              {snap.isRunning
                ? "Generating Architecture"
                : snap.status === "failed"
                  ? "Generation Failed"
                  : snap.status === "interrupted"
                    ? "Run Interrupted"
                    : "Run Status"}
            </h2>
            <Badge variant="outline" className="font-mono text-xs">
              {snap.progress}%
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Runs in the background — live output streams per agent without interrupting navigation.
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

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[270px_minmax(0,1fr)]">
        <LiveRunAgentList
          stages={snap.stages}
          selectedAgent={activeStage?.agent ?? activeStage?.stage ?? null}
          nowMs={nowMs}
          onSelectAgent={setSelectedAgentKey}
        />

        <div className="min-w-0 space-y-3">
          {activeStage ? (
            <LiveRunStageCard stage={activeStage} nowMs={nowMs} />
          ) : (
            <div className="flex items-center gap-2 rounded-lg border bg-muted/20 p-4 text-xs text-muted-foreground">
              <LoaderCircleIcon className="size-4 animate-spin text-primary" />
              <span>Queued — waiting for worker to start...</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
