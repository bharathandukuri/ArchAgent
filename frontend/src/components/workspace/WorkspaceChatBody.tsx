import * as React from "react"
import { RefreshCwIcon, SparklesIcon, TrendingUpIcon } from "lucide-react"

import { AgentTracePanel } from "@/components/ai/AgentTracePanel"
import { PromptComposer } from "@/components/ai/PromptComposer"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ChatMessageList, type ChatTurn } from "@/components/workspace/ChatMessageList"
import { useRunStreamSnapshot, type RunStreamStore } from "@/hooks/useRunStreamStore"
import type { ProjectStatus } from "@/types/arch"

export type { ChatTurn }

const CHAT_SUGGESTIONS = ["Add Redis cache", "Explain bottlenecks", "Move auth to API Gateway"]

export interface WorkspaceChatBodyProps {
  streamStore: RunStreamStore
  query: string
  onQueryChange: (val: string) => void
  busy: boolean
  chatHistory: ChatTurn[]
  error: string | null
  runStatus?: ProjectStatus | null
  progress?: number
  currentAgent?: string | null
  failedAgent?: string | null
  onSubmitRefine: (query: string) => Promise<void>
  onPlanScale: (opts: { multiplier?: number; targetDau?: number }) => Promise<void>
  onRegenerate: (prompt: string) => Promise<void>
  onCancelRun: () => void
  onRetryRun?: () => void
  onClearLogs: () => void
  defaultPrompt: string
  hasVersion: boolean
  hideTrace?: boolean
}

export function WorkspaceChatBody({
  streamStore,
  query,
  onQueryChange,
  busy,
  chatHistory,
  error,
  runStatus,
  progress,
  currentAgent,
  failedAgent,
  onSubmitRefine,
  onPlanScale,
  onRegenerate,
  onCancelRun,
  onRetryRun,
  onClearLogs,
  defaultPrompt,
  hasVersion,
  hideTrace = false,
}: WorkspaceChatBodyProps) {
  const snap = useRunStreamSnapshot(streamStore)
  const [customDau, setCustomDau] = React.useState("")
  const [regenMode, setRegenMode] = React.useState(false)
  const [regenPrompt, setRegenPrompt] = React.useState(defaultPrompt)

  React.useEffect(() => {
    setRegenPrompt(defaultPrompt)
  }, [defaultPrompt])

  const effectiveStatus = snap.status ?? runStatus
  const effectiveBusy = busy || snap.isRunning

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <SparklesIcon className="size-3.5 text-primary" />
        <span>Architecture Assistant</span>
      </div>

      {hasVersion ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="xs" variant="outline" disabled={effectiveBusy} onClick={() => void onPlanScale({ multiplier: 10 })}>
              <TrendingUpIcon className="size-3" />
              Plan for 10x
            </Button>
            <Button type="button" size="xs" variant="outline" disabled={effectiveBusy} onClick={() => void onPlanScale({ multiplier: 100 })}>
              Plan for 100x
            </Button>
            <Button type="button" size="xs" variant="outline" disabled={effectiveBusy} onClick={() => setRegenMode((v) => !v)}>
              <RefreshCwIcon className="size-3" />
              Regenerate
            </Button>
          </div>

          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              min={1}
              value={customDau}
              onChange={(e) => setCustomDau(e.target.value)}
              placeholder="Custom target DAU..."
              aria-label="Custom target DAU"
              className="h-8 text-xs"
            />
            <Button
              type="button"
              size="xs"
              variant="secondary"
              disabled={effectiveBusy || !(Number(customDau) > 0)}
              onClick={() => Number(customDau) > 0 && void onPlanScale({ targetDau: Number(customDau) })}
            >
              Scale
            </Button>
          </div>
        </div>
      ) : null}

      {regenMode ? (
        <div className="space-y-2 rounded-md border bg-muted/20 p-2.5">
          <p className="text-xs font-medium">Regenerate inside this project</p>
          <Textarea value={regenPrompt} onChange={(e) => setRegenPrompt(e.target.value)} className="min-h-[80px] text-xs" aria-label="Updated project requirements" />
          <div className="flex justify-end gap-1.5">
            <Button type="button" size="xs" variant="ghost" onClick={() => setRegenMode(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="xs"
              disabled={effectiveBusy || !regenPrompt.trim()}
              onClick={() => {
                setRegenMode(false)
                void onRegenerate(regenPrompt.trim())
              }}
            >
              Run Regenerate
            </Button>
          </div>
        </div>
      ) : null}

      <ChatMessageList history={chatHistory} />

      <PromptComposer
        value={query}
        onChange={onQueryChange}
        onSubmit={onSubmitRefine}
        disabled={effectiveBusy || !hasVersion}
        ariaLabel="Ask AI or propose changes"
        submitLabel={effectiveBusy ? "Running" : "Send"}
        placeholder={hasVersion ? "Ask a question or request changes (e.g. 'Add Redis cache')..." : "Agents are generating v1..."}
        suggestions={hasVersion ? CHAT_SUGGESTIONS : []}
        onSelectSuggestion={(item) =>
          item === "Explain bottlenecks"
            ? onQueryChange("What are the current bottlenecks in this architecture?")
            : void onSubmitRefine(item)
        }
        minRows={2}
      />

      {!hideTrace ? (
        <AgentTracePanel
          stages={snap.stages}
          isRunning={effectiveBusy}
          runStatus={effectiveStatus}
          progress={snap.stages.length > 0 ? snap.progress : (progress ?? snap.progress)}
          currentAgent={snap.currentAgent ?? currentAgent}
          failedAgent={snap.failedAgent ?? failedAgent}
          errorMessage={snap.errorMessage ?? error}
          planSteps={snap.planSteps}
          affectedAgents={snap.affectedAgents}
          onCancel={onCancelRun}
          onRetry={onRetryRun}
          onClear={onClearLogs}
        />
      ) : null}
    </div>
  )
}
