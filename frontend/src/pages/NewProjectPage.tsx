import * as React from "react"
import { AlertCircleIcon, RefreshCwIcon, SparklesIcon } from "lucide-react"
import { useLocation, useNavigate } from "react-router-dom"

import { PromptComposer } from "@/components/ai/PromptComposer"
import { ScaleOverridePanel } from "@/components/new-project/ScaleOverridePanel"
import { useShell } from "@/components/shell/ShellContext"
import { useToast } from "@/components/ToastProvider"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { enqueueGenerateRun, enqueueProjectRun, matchProjects } from "@/lib/api"
import { DEFAULT_SCALE, EXAMPLE_PROMPTS } from "@/lib/presets"
import type { ProjectMatch, ScaleMetrics } from "@/types/arch"

const DRAFT_PROMPT_KEY = "archagent-draft-prompt"

export function NewProjectPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { showToast } = useToast()
  const { setBreadcrumbs, setHeaderActions } = useShell()

  React.useEffect(() => {
    setBreadcrumbs([{ label: "Projects", to: "/" }, { label: "New Architecture" }])
    setHeaderActions(null)
  }, [setBreadcrumbs, setHeaderActions])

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
    if (statePrompt) setPrompt(statePrompt)
  }, [statePrompt])

  React.useEffect(() => {
    try {
      window.sessionStorage.setItem(DRAFT_PROMPT_KEY, prompt)
    } catch {
      // ignore storage errors
    }
  }, [prompt])

  const [useScaleOverrides, setUseScaleOverrides] = React.useState(false)
  const [scaleForm, setScaleForm] = React.useState<ScaleMetrics>(DEFAULT_SCALE)
  const [submitting, setSubmitting] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const [similarMatch, setSimilarMatch] = React.useState<ProjectMatch | null>(null)

  const executeGeneration = async (targetProjectId?: string) => {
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
        // ignore storage errors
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
      // Proceed even if similarity lookup fails
    }
    await executeGeneration()
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5 py-4 sm:py-8">
      <div className="space-y-1.5 text-center sm:text-left">
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
          <SparklesIcon className="size-3.5" />
          Multi-Agent Architecture Generator
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">New Software Architecture</h1>
        <p className="text-sm text-muted-foreground">
          Describe what you want to build. ArchAgent estimates workload numbers, models the schema,
          and compiles HLD, sequences, SQL DDL, and OpenAPI specs.
        </p>
      </div>

      <PromptComposer
        value={prompt}
        onChange={setPrompt}
        onSubmit={checkMatchesAndGenerate}
        disabled={submitting}
        ariaLabel="Requirements & Scale Numbers"
        submitLabel={submitting ? "Queuing..." : "Generate Architecture"}
        placeholder="Describe your application, actors, workflows, or optional scale targets..."
        suggestions={EXAMPLE_PROMPTS.map((p) => p.title)}
        onSelectSuggestion={(title) => {
          const found = EXAMPLE_PROMPTS.find((p) => p.title === title)
          if (found) setPrompt(found.prompt)
        }}
        minRows={6}
        footerLeft={<span>Runs in the background — safe to navigate or refresh anytime.</span>}
      />

      <ScaleOverridePanel
        enabled={useScaleOverrides}
        onEnabledChange={setUseScaleOverrides}
        scale={scaleForm}
        onScaleChange={setScaleForm}
      />

      {errorMsg ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
          <span className="flex items-center gap-2">
            <AlertCircleIcon className="size-4 shrink-0" />
            <span>{errorMsg}</span>
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => void checkMatchesAndGenerate(prompt)}
          >
            <RefreshCwIcon className="size-3" />
            Retry
          </Button>
        </div>
      ) : null}

      <AlertDialog
        open={Boolean(similarMatch)}
        onOpenChange={(open) => !open && setSimilarMatch(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Similar Project Exists</AlertDialogTitle>
            <AlertDialogDescription>
              This looks related to <strong>{similarMatch?.project.title}</strong> (v
              {similarMatch?.project.latest_version_num}). Add as a new version there or create a
              separate project?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="outline"
              onClick={() => void executeGeneration(similarMatch?.project.id)}
            >
              Add as New Version
            </Button>
            <AlertDialogAction onClick={() => void executeGeneration()}>
              Create Separate Project
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
