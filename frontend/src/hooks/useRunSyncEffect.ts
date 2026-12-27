import * as React from "react"

import type { RunStreamStore } from "@/hooks/useRunStreamStore"
import { getRunDetail, streamBackgroundRun } from "@/lib/api"
import type { AgentRunSummary, ProposalOut } from "@/types/arch"

export function useRunSyncEffect({
  activeRun,
  replayTrigger,
  streamStore,
  reload,
  setLiveRun,
  setProposal,
  onAssistantMessage,
  setAiBusy,
  setAiError,
  showToast,
}: {
  activeRun: AgentRunSummary | null | undefined
  replayTrigger: number
  streamStore: RunStreamStore
  reload: () => Promise<void>
  setLiveRun: (run: AgentRunSummary | null) => void
  setProposal: (proposal: ProposalOut | null) => void
  onAssistantMessage: (text: string) => void
  setAiBusy: (busy: boolean) => void
  setAiError: (err: string | null) => void
  showToast: (message: string, variant?: "default" | "success" | "error") => void
}) {
  const abortRef = React.useRef<AbortController | null>(null)
  const attachedRunIdRef = React.useRef<string | null>(null)
  const lastEventRef = React.useRef<{ runId: string; replay: number; lastId: number }>({
    runId: "",
    replay: -1,
    lastId: 0,
  })

  React.useEffect(() => {
    const run = activeRun
    if (!run) return
    const isRunning = run.status === "queued" || run.status === "generating"
    const runKey = `${run.id}:${replayTrigger}:${isRunning ? "live" : run.status}`
    if (attachedRunIdRef.current === runKey) return
    attachedRunIdRef.current = runKey

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    let cancelled = false

    async function syncRun() {
      if (!run) return
      const isNewCursor =
        lastEventRef.current.runId !== run.id || lastEventRef.current.replay !== replayTrigger
      if (isNewCursor) {
        lastEventRef.current = { runId: run.id, replay: replayTrigger, lastId: 0 }
        streamStore.clear()
        streamStore.setMeta({
          runId: run.id,
          status: run.status,
          isRunning,
          progress: run.progress,
          currentAgent: run.current_agent,
          failedAgent: run.failed_agent,
          errorMessage: run.error_message,
        })
      }

      if (isRunning) {
        setAiBusy(true)
        setAiError(null)
        try {
          const resultData = await streamBackgroundRun(
            run.id,
            (evt) => {
              if (typeof evt.id === "number" && evt.id > lastEventRef.current.lastId) {
                lastEventRef.current.lastId = evt.id
              }
              streamStore.applyEvent(evt)
            },
            { afterId: lastEventRef.current.lastId, signal: controller.signal }
          )
          if (cancelled) return
          if (resultData && "proposal" in resultData && resultData.proposal) {
            const prop = resultData.proposal as ProposalOut
            setProposal(prop)
            onAssistantMessage(prop.answer)
            showToast("Proposal ready — review and Accept or Discard")
          } else {
            if (resultData && typeof resultData.answer === "string") {
              onAssistantMessage(String(resultData.answer))
            }
            await reload()
          }
        } catch (err) {
          if (!cancelled && !(err instanceof DOMException && err.name === "AbortError")) {
            setAiError(err instanceof Error ? err.message : "Run failed")
            await reload()
          }
        } finally {
          if (!cancelled) setAiBusy(false)
        }
      } else {
        try {
          const detail = await getRunDetail(run.id)
          if (cancelled) return
          setLiveRun(detail)
          setAiError(detail.error_message)
          streamStore.clear()
          streamStore.setMeta({
            runId: detail.id,
            status: detail.status,
            isRunning: false,
            progress: detail.progress,
            currentAgent: detail.current_agent,
            failedAgent: detail.failed_agent,
            errorMessage: detail.error_message,
          })
          for (const ev of detail.events) {
            streamStore.applyEvent(ev)
          }
        } catch {
          // ignore trace lookup failures when viewing old projects
        }
      }
    }

    void syncRun()
    return () => {
      cancelled = true
      controller.abort()
      if (attachedRunIdRef.current === runKey) {
        attachedRunIdRef.current = null
      }
    }
  }, [
    activeRun,
    replayTrigger,
    reload,
    showToast,
    streamStore,
    setLiveRun,
    setProposal,
    onAssistantMessage,
    setAiBusy,
    setAiError,
  ])
}
