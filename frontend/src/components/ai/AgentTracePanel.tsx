import * as React from "react"
import {
  AlertCircleIcon,
  BotIcon,
  BrainIcon,
  CheckCircle2Icon,
  CopyIcon,
  EraserIcon,
  LoaderCircleIcon,
  RefreshCwIcon,
  RouteIcon,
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
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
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

const AGENT_LABELS: Record<string, string> = {
  requirements_analyst: "Requirements Analyst",
  capacity_planner: "Capacity Planner",
  system_architect: "System Architect",
  data_modeler: "Data Modeler",
  flow_designer: "Flow Designer",
  api_designer: "API Designer",
  narrative: "Trade-offs & Risks",
  reviewer: "Reviewer",
  change_agent: "Change Agent",
  scale_plan: "Scale Planner",
  compiler: "Deterministic Compilers",
  scope: "Requirements Analyst",
  operations: "Capacity Planner",
  hld: "System Architect",
  erd: "Data Modeler",
  lld: "Flow Designer",
  api: "API Designer",
  review: "Reviewer",
  refine: "Change Agent",
  compiling: "Deterministic Compilers",
}

function formatDuration(stage: StageLog, nowMs: number): string {
  if (stage.durationMs !== undefined) {
    return `${(stage.durationMs / 1000).toFixed(1)}s`
  }
  const end = stage.endedAtMs ?? nowMs
  return `${Math.max(0, (end - stage.startedAtMs) / 1000).toFixed(1)}s`
}

function StreamingCodeBlock({ value, isStreaming }: { value: string; isStreaming: boolean }) {
  const preRef = React.useRef<HTMLPreElement | null>(null)
  const pinnedRef = React.useRef(true)

  React.useEffect(() => {
    if (!isStreaming || !pinnedRef.current || !preRef.current) return
    preRef.current.scrollTop = preRef.current.scrollHeight
  }, [value, isStreaming])

  return (
    <CodeBlock size="sm">
      <CodeBlockHeader>
        <CodeBlockTitle>Raw JSON Output</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={value} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent
        ref={preRef}
        wrap
        onScroll={(e) => {
          const el = e.currentTarget
          pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
        className="max-h-40 text-[11px]"
      >
        {value}
      </CodeBlockContent>
    </CodeBlock>
  )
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
    if (stages.length === 0) {
      setOpenOverrides({})
    }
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
    <div className="space-y-3 rounded-lg border bg-card p-3 text-sm">
      {/* Plan / Overall Progress Header */}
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

      {/* Subagent Steps Trace (Raw output collapsed by default) */}
      <Trace>
        {stages.map((stage) => {
          const title = AGENT_LABELS[stage.agent || stage.stage] ?? stage.stage
          const isError = stage.status === "error"
          const isStepRunning = stage.status === "running" || stage.status === "retrying"
          const hasTokens = stage.promptTokens !== undefined || stage.outputTokens !== undefined
          const combinedThinking = stage.attempts
            .map((a) => a.thinkingOutput?.trim())
            .filter(Boolean)
            .join("\n\n")

          const isExpanded = openOverrides[stage.id] ?? (isStepRunning || isError)

          return (
            <TraceCollapsible
              key={stage.id}
              open={isExpanded}
              onOpenChange={(nextOpen) =>
                setOpenOverrides((prev) => ({ ...prev, [stage.id]: nextOpen }))
              }
            >
              <TraceCollapsibleTrigger className="w-full justify-between">
                <TraceLine
                  status={isError ? "error" : isStepRunning ? "running" : undefined}
                  className="text-xs"
                >
                  <TraceIcon>
                    {isError ? (
                      <AlertCircleIcon className="text-destructive" />
                    ) : isStepRunning ? (
                      <LoaderCircleIcon className="animate-spin text-primary" />
                    ) : (
                      <BotIcon className="text-muted-foreground" />
                    )}
                  </TraceIcon>
                  <TraceTitle className="font-medium text-foreground">{title}</TraceTitle>
                  {stage.resumed ? (
                    <Badge variant="secondary" className="text-[10px]">
                      cached
                    </Badge>
                  ) : null}
                  {stage.attempts.length > 1 ? (
                    <Badge variant="outline" className="text-[10px]">
                      {stage.attempts.length} attempts
                    </Badge>
                  ) : null}
                  <TraceDescription className="font-mono text-[11px]">
                    {formatDuration(stage, nowMs)}
                    {hasTokens
                      ? ` · ${stage.promptTokens ?? 0}in/${stage.outputTokens ?? 0}out`
                      : ""}
                  </TraceDescription>
                </TraceLine>
              </TraceCollapsibleTrigger>

              <TraceCollapsibleContent className="space-y-2 text-xs">
                {stage.phase && (isStepRunning) ? (
                  <div className="flex items-center gap-2 rounded border bg-muted/30 px-2 py-1.5 text-xs">
                    <LoaderCircleIcon className="size-3 animate-spin text-primary" />
                    <span>{stage.phase}</span>
                    <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                      {formatDuration(stage, nowMs)}
                    </span>
                  </div>
                ) : stage.message ? (
                  <p className="text-muted-foreground">{stage.message}</p>
                ) : null}

                {/* Reasoning block shown ONLY when the model actually returned thinking */}
                {combinedThinking.length > 0 ? (
                  <TraceCollapsible defaultOpen={isStepRunning}>
                    <TraceCollapsibleTrigger>
                      <TraceLine status={isStepRunning ? "running" : undefined} className="text-xs">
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
                ) : null}

                {/* Per-attempt raw output & validation errors */}
                {stage.attempts.map((att) => (
                  <div key={att.attempt} className="space-y-1.5">
                    {stage.attempts.length > 1 ? (
                      <div className="flex items-center gap-2 text-[11px] font-medium">
                        <span>Attempt {att.attempt}</span>
                        <Badge
                          variant={att.status === "failed" ? "destructive" : "secondary"}
                          className="text-[10px]"
                        >
                          {att.status}
                        </Badge>
                      </div>
                    ) : null}

                    {att.validationError ? (
                      <div className="rounded border border-destructive/40 bg-destructive/10 px-2 py-1 font-mono text-[11px] text-destructive">
                        {att.validationError}
                      </div>
                    ) : null}

                    {att.rawOutput ? (
                      <StreamingCodeBlock
                        value={att.rawOutput}
                        isStreaming={isStepRunning && att.status === "running"}
                      />
                    ) : null}
                  </div>
                ))}
              </TraceCollapsibleContent>
            </TraceCollapsible>
          )
        })}
      </Trace>
    </div>
  )
}
