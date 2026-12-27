import * as React from "react"
import { MessageSquare, RefreshCw, Send, Sparkles, TrendingUp, X } from "lucide-react"

import { StreamLogPanel } from "@/components/StreamLogPanel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { StageLog } from "@/types/arch"

export interface WorkspaceSidePanelProps {
  query: string
  onQueryChange: (val: string) => void
  busy: boolean
  lastAnswer: string | null
  error: string | null
  stages: StageLog[]
  onSubmitRefine: (queryText: string) => Promise<void>
  onPlanScale: (opts: { multiplier?: number; targetDau?: number }) => Promise<void>
  onRegenerate: (promptText: string) => Promise<void>
  onCancelStream: () => void
  onClearLogs: () => void
  defaultPrompt: string
}

export function WorkspaceSidePanel({
  query,
  onQueryChange,
  busy,
  lastAnswer,
  error,
  stages,
  onSubmitRefine,
  onPlanScale,
  onRegenerate,
  onCancelStream,
  onClearLogs,
  defaultPrompt,
}: WorkspaceSidePanelProps) {
  const [customDau, setCustomDau] = React.useState("")
  const [mobileOpen, setMobileOpen] = React.useState(false)
  const [regenMode, setRegenMode] = React.useState(false)
  const [regenPrompt, setRegenPrompt] = React.useState(defaultPrompt)

  React.useEffect(() => {
    setRegenPrompt(defaultPrompt)
  }, [defaultPrompt])

  const panelContent = (
    <div className="flex flex-col gap-3">
      <Card>
        <CardHeader className="border-b pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Sparkles className="size-4" />
              Architecture Assistant
            </CardTitle>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="lg:hidden"
              onClick={() => setMobileOpen(false)}
              aria-label="Close assistant sheet"
            >
              <X className="size-3.5" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 p-3">
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Quick actions
            </p>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => void onSubmitRefine("Add caching")}
              >
                Add caching
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => void onPlanScale({ multiplier: 10 })}
              >
                <TrendingUp className="size-3" />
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
                <RefreshCw className="size-3" />
                Regenerate
              </Button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              min={1}
              value={customDau}
              onChange={(e) => setCustomDau(e.target.value)}
              placeholder="Custom DAU..."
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

          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (query.trim() && !busy) {
                void onSubmitRefine(query.trim())
              }
            }}
            className="space-y-2"
          >
            <Textarea
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Ask a question or propose a change (e.g. 'Add Redis cache for reads')..."
              className="min-h-[88px] text-xs"
              aria-label="Ask AI or propose changes"
            />
            <Button
              type="submit"
              size="sm"
              className="w-full"
              disabled={busy || !query.trim()}
            >
              <Send className="size-3.5" />
              {busy ? "Running..." : "Send"}
            </Button>
          </form>

          {error ? (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
              {error}
            </div>
          ) : null}

          {lastAnswer ? (
            <div className="space-y-1 rounded-md border bg-muted/20 p-2.5 text-xs">
              <Badge variant="outline" className="text-[10px]">
                AI Response
              </Badge>
              <p className="leading-relaxed text-foreground">{lastAnswer}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <StreamLogPanel
        stages={stages}
        isStreaming={busy}
        compact
        onCancel={onCancelStream}
        onClear={onClearLogs}
      />
    </div>
  )

  return (
    <>
      <aside className="hidden w-full shrink-0 lg:block lg:w-[360px] xl:w-[390px]">
        <div className="sticky top-4">{panelContent}</div>
      </aside>

      <div className="lg:hidden">
        {!mobileOpen ? (
          <div className="fixed right-4 bottom-4 z-30">
            <Button
              type="button"
              size="sm"
              className="shadow-lg"
              onClick={() => setMobileOpen(true)}
            >
              <MessageSquare className="size-4" />
              AI Assistant
            </Button>
          </div>
        ) : (
          <div className="fixed inset-x-0 bottom-0 z-40 max-h-[80vh] overflow-y-auto rounded-t-xl border-t bg-background p-4 shadow-2xl">
            {panelContent}
          </div>
        )}
      </div>
    </>
  )
}
