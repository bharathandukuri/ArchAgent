import * as React from "react"
import {
  AlertCircleIcon,
  BotIcon,
  BrainIcon,
  CheckCircle2Icon,
  CircleDashedIcon,
  ClockIcon,
  LoaderCircleIcon,
  RefreshCwIcon,
  SquareIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ui/code-block"
import { Progress } from "@/components/ui/progress"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import { useRunStreamSnapshot, type RunStreamStore } from "@/hooks/useRunStreamStore"

const PIPELINE_STEPS = [
  { agent: "requirements_analyst", label: "Requirements Analyst" },
  { agent: "capacity_planner", label: "Capacity Planner" },
  { agent: "system_architect", label: "System Architect" },
  { agent: "data_modeler", label: "Data Modeler" },
  { agent: "flow_designer", label: "Flow Designer" },
  { agent: "api_designer", label: "API Designer" },
  { agent: "narrative", label: "Trade-offs & Risks" },
  { agent: "reviewer", label: "Reviewer" },
  { agent: "compiler", label: "Compilers" },
]

export interface LiveRunMainViewProps {
  streamStore: RunStreamStore
  onCancel: () => void
  onRetry?: () => void
}

export function LiveRunMainView({ streamStore, onCancel, onRetry }: LiveRunMainViewProps) {
  const snap = useRunStreamSnapshot(streamStore)
  const [nowMs, setNowMs] = React.useState(() => Date.now())
  const outputRef = React.useRef<HTMLPreElement | null>(null)

  React.useEffect(() => {
    if (!snap.isRunning) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 200)
    return () => window.clearInterval(timer)
  }, [snap.isRunning])

  const activeStage =
    [...snap.stages].reverse().find((s) => s.status === "running" || s.status === "retrying") ??
    snap.stages[snap.stages.length - 1] ??
    null

  const latestAttempt = activeStage?.attempts[activeStage.attempts.length - 1] ?? null
  const combinedThinking =
    activeStage?.attempts.map((a) => a.thinkingOutput?.trim()).filter(Boolean).join("\n\n") ?? ""

  React.useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight
    }
  }, [latestAttempt?.rawOutput])

  const canRetry =
    !snap.isRunning &&
    onRetry &&
    (snap.status === "failed" || snap.status === "interrupted" || snap.status === "cancelled")

  const activeElapsedS = activeStage
    ? Math.max(0, ((activeStage.endedAtMs ?? nowMs) - activeStage.startedAtMs) / 1000).toFixed(1)
    : "0.0"

  const isWaitingForFirstToken =
    Boolean(activeStage) &&
    (activeStage?.status === "running" || activeStage?.status === "retrying") &&
    !latestAttempt?.rawOutput &&
    !combinedThinking

  return (
    <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold">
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
            Runs in the background — live stream updates automatically without blocking navigation.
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

      <Progress value={snap.progress} className="h-2" />

      {snap.errorMessage ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {snap.errorMessage}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Left: Agent checklist */}
        <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Agents
          </p>
          {PIPELINE_STEPS.map((step) => {
            const matched = [...snap.stages]
              .reverse()
              .find((s) => s.agent === step.agent || s.stage === step.agent)
            const st = matched?.status ?? "pending"
            const elapsed = matched
              ? matched.durationMs !== undefined
                ? `${(matched.durationMs / 1000).toFixed(1)}s`
                : `${Math.max(0, ((matched.endedAtMs ?? nowMs) - matched.startedAtMs) / 1000).toFixed(1)}s`
              : null

            return (
              <div
                key={step.agent}
                className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {st === "done" ? (
                    <CheckCircle2Icon className="size-3.5 shrink-0 text-primary" />
                  ) : st === "running" || st === "retrying" ? (
                    <LoaderCircleIcon className="size-3.5 shrink-0 animate-spin text-primary" />
                  ) : st === "error" ? (
                    <AlertCircleIcon className="size-3.5 shrink-0 text-destructive" />
                  ) : (
                    <CircleDashedIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <span className="truncate font-medium">{step.label}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  {elapsed ?? "pending"}
                </span>
              </div>
            )
          })}
        </div>

        {/* Right: Large live streaming view */}
        <div className="space-y-3">
          {activeStage ? (
            <div className="space-y-3 rounded-lg border bg-background p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <BotIcon className="size-4 text-primary" />
                  <span>{activeStage.agent || activeStage.stage}</span>
                  {activeStage.attempts.length > 1 ? (
                    <Badge variant="outline" className="text-[11px]">
                      Attempt {latestAttempt?.attempt ?? 1}
                    </Badge>
                  ) : null}
                </div>
                <span className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
                  <ClockIcon className="size-3.5" />
                  {activeElapsedS}s
                </span>
              </div>

              {isWaitingForFirstToken ? (
                <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2.5 text-xs">
                  <LoaderCircleIcon className="size-3.5 animate-spin text-primary" />
                  <span className="font-medium">
                    {activeStage.phase || "Loading model / reading prompt..."}
                  </span>
                  <span className="ml-auto font-mono text-muted-foreground">{activeElapsedS}s</span>
                </div>
              ) : null}

              {combinedThinking ? (
                <Trace>
                  <TraceCollapsible defaultOpen={activeStage.status === "running"}>
                    <TraceCollapsibleTrigger>
                      <TraceLine status={activeStage.status === "running" ? "running" : undefined}>
                        <TraceIcon>
                          <BrainIcon />
                        </TraceIcon>
                        <TraceTitle>Reasoning</TraceTitle>
                      </TraceLine>
                    </TraceCollapsibleTrigger>
                    <TraceCollapsibleContent className="whitespace-pre-wrap text-xs">
                      {combinedThinking}
                    </TraceCollapsibleContent>
                  </TraceCollapsible>
                </Trace>
              ) : null}

              {latestAttempt?.validationError ? (
                <div className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 font-mono text-xs text-destructive">
                  {latestAttempt.validationError}
                </div>
              ) : null}

              {latestAttempt?.rawOutput ? (
                <CodeBlock>
                  <CodeBlockHeader>
                    <CodeBlockTitle>Live Streaming Output</CodeBlockTitle>
                    <CodeBlockActions>
                      <CodeBlockCopyButton value={latestAttempt.rawOutput} />
                    </CodeBlockActions>
                  </CodeBlockHeader>
                  <CodeBlockContent ref={outputRef} wrap className="max-h-72 text-xs">
                    {latestAttempt.rawOutput}
                  </CodeBlockContent>
                </CodeBlock>
              ) : null}
            </div>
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
