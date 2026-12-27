import * as React from "react"
import { AlertCircle, ChevronDown, ChevronRight, SlidersHorizontal, Sparkles } from "lucide-react"
import { Link, useLocation, useNavigate } from "react-router-dom"

import { StreamLogPanel } from "@/components/StreamLogPanel"
import { useToast } from "@/components/ToastProvider"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { useStreamLogs } from "@/hooks/useStreamLogs"
import { generateProjectStream } from "@/lib/api"
import { DEFAULT_SCALE, EXAMPLE_PROMPTS } from "@/lib/presets"
import type { ScaleMetrics } from "@/types/arch"

const DRAFT_PROMPT_KEY = "archagent-draft-prompt"

export function NewProjectPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { showToast } = useToast()
  const statePrompt =
    typeof (location.state as { prompt?: unknown } | null)?.prompt === "string"
      ? (location.state as { prompt: string }).prompt
      : ""

  const [prompt, setPrompt] = React.useState(() => {
    if (statePrompt) return statePrompt
    try {
      return window.sessionStorage.getItem(DRAFT_PROMPT_KEY) ?? ""
    } catch {
      return ""
    }
  })

  React.useEffect(() => {
    if (statePrompt) {
      setPrompt(statePrompt)
    }
  }, [statePrompt])

  React.useEffect(() => {
    try {
      window.sessionStorage.setItem(DRAFT_PROMPT_KEY, prompt)
    } catch {
      // ignore
    }
  }, [prompt])
  const [showScale, setShowScale] = React.useState(false)
  const [useScaleOverrides, setUseScaleOverrides] = React.useState(false)
  const [scaleForm, setScaleForm] = React.useState<ScaleMetrics>(DEFAULT_SCALE)

  const [generating, setGenerating] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const { stages, applyEvent, clear: clearLogs } = useStreamLogs()
  const abortRef = React.useRef<AbortController | null>(null)

  const handleCancel = React.useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const runGeneration = async () => {
    if (!prompt.trim() || generating) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setGenerating(true)
    setErrorMsg(null)
    clearLogs()

    try {
      const ws = await generateProjectStream(
        {
          prompt: prompt.trim(),
          scale_overrides: useScaleOverrides ? scaleForm : null,
        },
        (evt) => applyEvent(evt),
        controller.signal
      )
      try {
        window.sessionStorage.removeItem(DRAFT_PROMPT_KEY)
      } catch {
        // ignore
      }
      navigate(`/projects/${ws.project.id}`)
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setErrorMsg("Generation cancelled.")
      } else {
        setErrorMsg(err instanceof Error ? err.message : "Failed to generate architecture")
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setGenerating(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    await runGeneration()
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link to="/" className="hover:text-foreground hover:underline">
          Projects
        </Link>
        <span>/</span>
        <span className="font-medium text-foreground">New Project</span>
      </nav>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="size-4" />
            New Software Architecture
          </CardTitle>
        </CardHeader>

        <CardContent>
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLE_PROMPTS.map((preset) => (
                <Button
                  key={preset.title}
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setPrompt(preset.prompt)}
                >
                  {preset.title}
                </Button>
              ))}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="requirements-prompt">Requirements &amp; Scale Numbers</Label>
              <Textarea
                id="requirements-prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={5}
                placeholder="Describe the system, users, scale numbers (DAU, RPS, latency SLO, retention)..."
                className="resize-y text-sm"
              />
            </div>

            <div className="rounded-lg border bg-muted/20">
              <button
                type="button"
                aria-expanded={showScale}
                onClick={() => setShowScale((s) => !s)}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium hover:bg-muted/40"
              >
                <span className="flex items-center gap-1.5">
                  {showScale ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )}
                  <SlidersHorizontal className="size-3.5" />
                  Optional Scale Overrides
                </span>
                <span className="text-muted-foreground">
                  {useScaleOverrides ? "Active" : "Auto-extracted from prompt"}
                </span>
              </button>

              {showScale ? (
                <div className="space-y-3 border-t p-3">
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={useScaleOverrides}
                      onChange={(e) => setUseScaleOverrides(e.target.checked)}
                    />
                    Override extracted scale numbers with the values below
                  </label>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <Label htmlFor="scale-dau" className="text-xs">
                        DAU
                      </Label>
                      <Input
                        id="scale-dau"
                        type="number"
                        value={scaleForm.dau}
                        onChange={(e) =>
                          setScaleForm((s) => ({ ...s, dau: Number(e.target.value) || 1 }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label htmlFor="scale-avg-rps" className="text-xs">
                        Avg RPS
                      </Label>
                      <Input
                        id="scale-avg-rps"
                        type="number"
                        value={scaleForm.avg_rps}
                        onChange={(e) =>
                          setScaleForm((s) => ({ ...s, avg_rps: Number(e.target.value) || 1 }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label htmlFor="scale-peak-rps" className="text-xs">
                        Peak RPS
                      </Label>
                      <Input
                        id="scale-peak-rps"
                        type="number"
                        value={scaleForm.peak_rps}
                        onChange={(e) =>
                          setScaleForm((s) => ({ ...s, peak_rps: Number(e.target.value) || 1 }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label htmlFor="scale-rw" className="text-xs">
                        Read:Write
                      </Label>
                      <Input
                        id="scale-rw"
                        value={scaleForm.read_write_ratio}
                        onChange={(e) =>
                          setScaleForm((s) => ({ ...s, read_write_ratio: e.target.value }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label htmlFor="scale-payload" className="text-xs">
                        Payload (KB)
                      </Label>
                      <Input
                        id="scale-payload"
                        type="number"
                        value={scaleForm.avg_payload_kb}
                        onChange={(e) =>
                          setScaleForm((s) => ({
                            ...s,
                            avg_payload_kb: Number(e.target.value) || 1,
                          }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label htmlFor="scale-retention" className="text-xs">
                        Retention (yrs)
                      </Label>
                      <Input
                        id="scale-retention"
                        type="number"
                        value={scaleForm.retention_years}
                        onChange={(e) =>
                          setScaleForm((s) => ({
                            ...s,
                            retention_years: Number(e.target.value) || 1,
                          }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label htmlFor="scale-p99" className="text-xs">
                        p99 Latency (ms)
                      </Label>
                      <Input
                        id="scale-p99"
                        type="number"
                        value={scaleForm.p99_latency_ms}
                        onChange={(e) =>
                          setScaleForm((s) => ({
                            ...s,
                            p99_latency_ms: Number(e.target.value) || 10,
                          }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label htmlFor="scale-sla" className="text-xs">
                        Availability SLA
                      </Label>
                      <Input
                        id="scale-sla"
                        value={scaleForm.availability_sla}
                        onChange={(e) =>
                          setScaleForm((s) => ({ ...s, availability_sla: e.target.value }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={generating || !prompt.trim()}>
                {generating ? (
                  <>
                    <Spinner className="size-4" />
                    Generating...
                  </>
                ) : (
                  <>
                    <Sparkles className="size-4" />
                    Generate Architecture
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {errorMsg ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <Button type="button" size="xs" variant="outline" onClick={() => void runGeneration()}>
            Retry
          </Button>
        </div>
      ) : null}

      <StreamLogPanel
        stages={stages}
        isStreaming={generating}
        onCancel={handleCancel}
        onClear={clearLogs}
        onCopy={() => showToast("Copied stream logs")}
      />
    </div>
  )
}
