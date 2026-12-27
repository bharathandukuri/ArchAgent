import {
  AlertCircleIcon,
  CheckCircle2Icon,
  CircleDashedIcon,
  LoaderCircleIcon,
} from "lucide-react"

import { PIPELINE_STEPS, formatStageDuration } from "@/components/ai/agentLabels"
import {
  Trace,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import { cn } from "@/lib/utils"
import type { StageLog } from "@/types/arch"

export function LiveRunAgentList({
  stages,
  selectedAgent,
  nowMs,
  onSelectAgent,
}: {
  stages: StageLog[]
  selectedAgent: string | null
  nowMs: number
  onSelectAgent: (agentKey: string) => void
}) {
  return (
    <div className="rounded-lg border bg-muted/20 p-3">
      <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        Subagents
      </p>
      <Trace className="gap-1">
        {PIPELINE_STEPS.map((step) => {
          const matched = [...stages]
            .reverse()
            .find((s) => s.agent === step.agent || s.stage === step.agent)
          const st = matched?.status ?? "pending"
          const isSelected = selectedAgent === step.agent

          return (
            <button
              key={step.agent}
              type="button"
              onClick={() => matched && onSelectAgent(step.agent)}
              disabled={!matched}
              className={cn(
                "w-full rounded-md px-2 py-1.5 text-left transition-colors",
                isSelected ? "bg-accent text-accent-foreground" : "hover:bg-muted/60",
                !matched && "cursor-default opacity-60 hover:bg-transparent"
              )}
            >
              <TraceLine
                status={st === "error" ? "error" : st === "running" || st === "retrying" ? "running" : undefined}
                className="text-xs"
              >
                <TraceIcon>
                  {st === "done" ? (
                    <CheckCircle2Icon className="text-primary" />
                  ) : st === "running" || st === "retrying" ? (
                    <LoaderCircleIcon className="animate-spin text-primary" />
                  ) : st === "error" ? (
                    <AlertCircleIcon className="text-destructive" />
                  ) : (
                    <CircleDashedIcon className="text-muted-foreground" />
                  )}
                </TraceIcon>
                <TraceTitle className="truncate font-medium text-foreground">
                  {step.label}
                </TraceTitle>
                <TraceDescription className="ml-auto shrink-0 font-mono text-[11px]">
                  {matched ? formatStageDuration(matched, nowMs) : "pending"}
                </TraceDescription>
              </TraceLine>
            </button>
          )
        })}
      </Trace>
    </div>
  )
}
