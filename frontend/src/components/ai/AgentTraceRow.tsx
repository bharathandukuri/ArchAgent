import * as React from "react"
import {
  AlertCircleIcon,
  BotIcon,
  BrainIcon,
  LoaderCircleIcon,
} from "lucide-react"

import { AGENT_LABELS, formatStageDuration } from "@/components/ai/agentLabels"
import { Badge } from "@/components/ui/badge"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ui/code-block"
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import type { StageLog } from "@/types/arch"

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

export function AgentTraceRow({
  stage,
  nowMs,
  open,
  onOpenChange,
}: {
  stage: StageLog
  nowMs: number
  open: boolean
  onOpenChange: (nextOpen: boolean) => void
}) {
  const title = AGENT_LABELS[stage.agent || stage.stage] ?? stage.stage
  const isError = stage.status === "error"
  const isStepRunning = stage.status === "running" || stage.status === "retrying"
  const hasTokens = stage.promptTokens !== undefined || stage.outputTokens !== undefined
  const combinedThinking = stage.attempts
    .map((a) => a.thinkingOutput?.trim())
    .filter(Boolean)
    .join("\n\n")

  return (
    <TraceCollapsible open={open} onOpenChange={onOpenChange}>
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
            {formatStageDuration(stage, nowMs)}
            {hasTokens ? ` · ${stage.promptTokens ?? 0}in/${stage.outputTokens ?? 0}out` : ""}
          </TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>

      <TraceCollapsibleContent className="space-y-2 text-xs">
        {stage.phase && isStepRunning ? (
          <div className="flex items-center gap-2 rounded border bg-muted/30 px-2 py-1.5 text-xs">
            <LoaderCircleIcon className="size-3 animate-spin text-primary" />
            <span>{stage.phase}</span>
            <span className="ml-auto font-mono text-[11px] text-muted-foreground">
              {formatStageDuration(stage, nowMs)}
            </span>
          </div>
        ) : stage.message ? (
          <p className="text-muted-foreground">{stage.message}</p>
        ) : null}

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
}
