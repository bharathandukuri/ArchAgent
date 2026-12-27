import * as React from "react"
import { AlertCircle, ChevronDown, ChevronRight, SlidersHorizontal, Sparkles } from "lucide-react"
import { Link, useLocation, useNavigate } from "react-router-dom"

import { PromptComposer } from "@/components/ai/PromptComposer"
import { useToast } from "@/components/ToastProvider"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { enqueueGenerateRun, enqueueProjectRun, matchProjects } from "@/lib/api"
import { DEFAULT_SCALE, EXAMPLE_PROMPTS } from "@/lib/presets"
import type { ProjectMatch, ScaleMetrics } from "@/types/arch"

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

  const [submitting, setSubmitting] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const [similarMatch, setSimilarMatch] = React.useState<ProjectMatch | null>(null)

  const executeBackgroundGeneration = async (targetProjectId?: string) => {
    if (!prompt.trim() || submitting) return
    setSimilarMatch(null)
    setSubmitting(true)
    setErrorMsg(null)

    try {
      const started = targetProjectId
        ? await enqueueProjectRun(targetProjectId, {
            kind: "regenerate",
            prompt: prompt.trim(),
            scale_overrides: useScaleOverrides ? scaleForm : null,
          })
        : await enqueueGenerateRun({
            prompt: prompt.trim(),
            scale_overrides: useScaleOverrides ? scaleForm : null,
          })
      try {
        window.sessionStorage.removeItem(DRAFT_PROMPT_KEY)
      } catch {
        // ignore
      }
      showToast("Run queued — opening workspace")
      navigate(`/projects/${started.project.id}`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to start architecture run")
    } finally {
      setSubmitting(false)
    }
  }

  const checkMatchesAndGenerate = async (promptText: string) => {
    if (!promptText.trim() || submitting) return
    try {
      const matches = await matchProjects(promptText.trim())
      if (matches.length > 0) {
        setSimilarMatch(matches[0])
        return
      }
    } catch {
      // Proceed if match fails
    }
    await executeBackgroundGeneration()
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

        <CardContent className="space-y-4">
          <PromptComposer
            value={prompt}
            onChange={setPrompt}
            onSubmit={checkMatchesAndGenerate}
            disabled={submitting}
            ariaLabel="Requirements & Scale Numbers"
            submitLabel={submitting ? "Queuing..." : "Generate Architecture"}
            placeholder="Describe the application you want to design (numbers are optional—ArchAgent estimates operations and concurrency)..."
            suggestions={EXAMPLE_PROMPTS.map((p) => p.title)}
            onSelectSuggestion={(title) => {
              const found = EXAMPLE_PROMPTS.find((p) => p.title === title)
              if (found) setPrompt(found.prompt)
            }}
            minRows={5}
            footerLeft={<span>Runs in the background; you can leave or refresh anytime.</span>}
          />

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
                {useScaleOverrides ? "Active" : "Auto-estimated from operations"}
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
                  Override estimated scale numbers with the values below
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
        </CardContent>
      </Card>

      {errorMsg ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => void executeBackgroundGeneration()}
          >
            Retry
          </Button>
        </div>
      ) : null}

      <Dialog
        open={similarMatch !== null}
        onOpenChange={(open) => {
          if (!open) setSimilarMatch(null)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Similar project already exists</DialogTitle>
            <DialogDescription>
              This request looks similar to{" "}
              <strong>
                {similarMatch?.project.title} (v{similarMatch?.project.latest_version_num})
              </strong>
              . Would you like to add this as a new version or create a separate project?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              onClick={() => void executeBackgroundGeneration()}
            >
              Create a separate project
            </Button>
            <Button
              type="button"
              onClick={() =>
                similarMatch && void executeBackgroundGeneration(similarMatch.project.id)
              }
            >
              Add as a new version of {similarMatch?.project.title}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
