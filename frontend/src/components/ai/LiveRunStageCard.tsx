import * as React from "react"
import { BotIcon, BrainIcon, ClockIcon, LoaderCircleIcon } from "lucide-react"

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
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import type { StageLog } from "@/types/arch"

export function LiveRunStageCard({ stage, nowMs }: { stage: StageLog; nowMs: number }) {
  const outputRef = React.useRef<HTMLPreElement | null>(null)
  const latestAttempt = stage.attempts[stage.attempts.length - 1] ?? null
  const combinedThinking = stage.attempts
    .map((a) => a.thinkingOutput?.trim())
    .filter(Boolean)
    .join("\n\n")

  React.useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight
    }
  }, [latestAttempt?.rawOutput])

  const elapsedS = formatStageDuration(stage, nowMs)
  const isWaitingForFirstToken =
    (stage.status === "running" || stage.status === "retrying") &&
    !latestAttempt?.rawOutput &&
    !combinedThinking

  return (
    <div className="space-y-3 rounded-lg border bg-background p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium">
          <BotIcon className="size-4 text-primary" />
          <span>{AGENT_LABELS[stage.agent || stage.stage] ?? (stage.agent || stage.stage)}</span>
          {stage.attempts.length > 1 ? (
            <Badge variant="outline" className="text-[11px]">
              Attempt {latestAttempt?.attempt ?? 1}
            </Badge>
          ) : null}
        </div>
        <span className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
          <ClockIcon className="size-3.5" />
          {elapsedS}
        </span>
      </div>

      {isWaitingForFirstToken ? (
        <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2.5 text-xs">
          <LoaderCircleIcon className="size-3.5 animate-spin text-primary" />
          <span className="font-medium">
            {stage.phase || "Loading model / reading prompt..."}
          </span>
          <span className="ml-auto font-mono text-muted-foreground">{elapsedS}</span>
        </div>
      ) : null}

      {combinedThinking ? (
        <Trace>
          <TraceCollapsible defaultOpen={stage.status === "running"}>
            <TraceCollapsibleTrigger>
              <TraceLine status={stage.status === "running" ? "running" : undefined}>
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
  )
}
