import * as React from "react"
import { MessageSquareIcon, RefreshCwIcon, SparklesIcon, TrendingUpIcon } from "lucide-react"

import { AgentTracePanel } from "@/components/ai/AgentTracePanel"
import { PromptComposer } from "@/components/ai/PromptComposer"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Message, MessageContent } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { useRunStreamSnapshot, type RunStreamStore } from "@/hooks/useRunStreamStore"
import type { ProjectStatus } from "@/types/arch"

export interface ChatTurn {
  id: string
  role: "user" | "assistant"
  text: string
  checkpointVersion?: number
}

export interface WorkspaceSidePanelProps {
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
  onSubmitRefine: (queryText: string) => Promise<void>
  onPlanScale: (opts: { multiplier?: number; targetDau?: number }) => Promise<void>
  onRegenerate: (promptText: string) => Promise<void>
  onCancelRun: () => void
  onRetryRun?: () => void
  onClearLogs: () => void
  defaultPrompt: string
  hasVersion: boolean
}

const CHAT_SUGGESTIONS = [
  "Add caching",
  "Add rate limiting",
  "Add read replica",
  "Explain bottlenecks",
]

export function WorkspaceSidePanel({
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
}: WorkspaceSidePanelProps) {
  const snap = useRunStreamSnapshot(streamStore)
  const effectiveBusy = busy || snap.isRunning
  const effectiveProgress = snap.progress > 0 ? snap.progress : progress
  const effectiveAgent = snap.currentAgent ?? currentAgent
  const effectiveFailed = snap.failedAgent ?? failedAgent
  const effectiveStatus = snap.status ?? runStatus
  const effectiveError = error ?? snap.errorMessage
  const [customDau, setCustomDau] = React.useState("")
  const [mobileOpen, setMobileOpen] = React.useState(false)
  const [regenMode, setRegenMode] = React.useState(false)
  const [regenPrompt, setRegenPrompt] = React.useState(defaultPrompt)
  const [panelWidth, setPanelWidth] = React.useState(390)

  React.useEffect(() => {
    setRegenPrompt(defaultPrompt)
  }, [defaultPrompt])

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = panelWidth
    const onMove = (moveEvent: MouseEvent) => {
      const next = Math.min(620, Math.max(300, startW - (moveEvent.clientX - startX)))
      setPanelWidth(next)
    }
    const onUp = () => {
      window.removeEventListener("mousemove", onMove)
      window.removeEventListener("mouseup", onUp)
    }
    window.addEventListener("mousemove", onMove)
    window.addEventListener("mouseup", onUp)
  }

  const panelBody = (
    <div className="flex flex-col gap-3">
      <Card>
        <CardHeader className="border-b pb-2.5">
          <CardTitle className="flex items-center gap-2 text-sm">
            <SparklesIcon className="size-4" />
            Architecture Assistant
          </CardTitle>
        </CardHeader>

        <CardContent className="space-y-3 p-3">
          {hasVersion ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void onPlanScale({ multiplier: 10 })}
                >
                  <TrendingUpIcon className="size-3" />
                  Plan for 10x
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void onPlanScale({ multiplier: 100 })}
                >
                  Plan for 100x
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setRegenMode((v) => !v)}
                >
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
                  disabled={busy || !(Number(customDau) > 0)}
                  onClick={() => {
                    const dau = Number(customDau)
                    if (dau > 0) void onPlanScale({ targetDau: dau })
                  }}
                >
                  Scale
                </Button>
              </div>
            </>
          ) : null}

          {regenMode ? (
            <div className="space-y-2 rounded-md border bg-muted/20 p-2.5">
              <p className="text-xs font-medium">Regenerate inside this project</p>
              <Textarea
                value={regenPrompt}
                onChange={(e) => setRegenPrompt(e.target.value)}
                className="min-h-[80px] text-xs"
                aria-label="Updated project requirements"
              />
              <div className="flex justify-end gap-1.5">
                <Button type="button" size="xs" variant="ghost" onClick={() => setRegenMode(false)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="xs"
                  disabled={busy || !regenPrompt.trim()}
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

          {/* Chat & Message Scroller */}
          {chatHistory.length > 0 ? (
            <MessageScrollerProvider>
              <MessageScroller className="max-h-56 rounded-md border bg-muted/10 p-2">
                <MessageScrollerViewport>
                  <MessageScrollerContent className="space-y-2">
                    {chatHistory.map((turn) => (
                      <MessageScrollerItem key={turn.id}>
                        {turn.role === "user" ? (
                          <Message align="end">
                            <MessageContent>
                              <Bubble align="end" variant="muted" className="text-xs">
                                <BubbleContent>{turn.text}</BubbleContent>
                              </Bubble>
                            </MessageContent>
                          </Message>
                        ) : (
                          <Message>
                            <MessageContent className="space-y-1 text-xs">
                              <Bubble variant="outline" className="text-xs">
                                <BubbleContent>{turn.text}</BubbleContent>
                              </Bubble>
                              {turn.checkpointVersion ? (
                                <span className="text-[11px] text-muted-foreground">
                                  Saved checkpoint v{turn.checkpointVersion}
                                </span>
                              ) : null}
                            </MessageContent>
                          </Message>
                        )}
                      </MessageScrollerItem>
                    ))}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
              </MessageScroller>
            </MessageScrollerProvider>
          ) : null}

          <PromptComposer
            value={query}
            onChange={onQueryChange}
            onSubmit={onSubmitRefine}
            disabled={busy || !hasVersion}
            ariaLabel="Ask AI or propose changes"
            submitLabel={busy ? "Running" : "Send"}
            placeholder={
              hasVersion
                ? "Ask a question or request changes (e.g. 'Add Redis cache')..."
                : "Agents are generating v1..."
            }
            suggestions={hasVersion ? CHAT_SUGGESTIONS : []}
            onSelectSuggestion={(item) => {
              if (item === "Explain bottlenecks") {
                onQueryChange("What are the current bottlenecks in this architecture?")
              } else {
                void onSubmitRefine(item)
              }
            }}
            minRows={2}
          />
        </CardContent>
      </Card>

      <AgentTracePanel
        stages={snap.stages}
        isRunning={effectiveBusy}
        runStatus={effectiveStatus}
        progress={effectiveProgress}
        currentAgent={effectiveAgent}
        failedAgent={effectiveFailed}
        errorMessage={effectiveError}
        planSteps={snap.planSteps}
        affectedAgents={snap.affectedAgents}
        onCancel={onCancelRun}
        onRetry={onRetryRun}
        onClear={onClearLogs}
      />
    </div>
  )

  return (
    <>
      {/* Resizable Desktop Panel */}
      <div className="hidden shrink-0 items-stretch gap-2 lg:flex">
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize assistant panel"
          tabIndex={0}
          onMouseDown={startResize}
          className="w-1.5 cursor-col-resize rounded bg-border/60 transition-colors hover:bg-primary/60"
        />
        <aside style={{ width: `${panelWidth}px` }} className="shrink-0">
          <div className="sticky top-4">{panelBody}</div>
        </aside>
      </div>

      {/* Mobile Bottom Sheet */}
      <div className="lg:hidden">
        <div className="fixed right-4 bottom-4 z-30">
          <Button
            type="button"
            size="sm"
            className="shadow-lg"
            onClick={() => setMobileOpen(true)}
          >
            <MessageSquareIcon className="size-4" />
            {effectiveBusy ? `Live (${effectiveProgress ?? 0}%)` : "Chat & Trace"}
          </Button>
        </div>

        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto p-4">
            <SheetHeader className="px-0 pt-0 pb-2">
              <SheetTitle>Chat &amp; Agent Trace</SheetTitle>
            </SheetHeader>
            {panelBody}
          </SheetContent>
        </Sheet>
      </div>
    </>
  )
}
