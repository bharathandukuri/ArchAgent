import * as React from "react"

import type { StageLog, StreamEvent } from "@/types/arch"

export function reduceStreamEvent(prev: StageLog[], evt: StreamEvent): StageLog[] {
  if (evt.type === "complete" || evt.type === "plan" || evt.type === "review_unresolved") {
    return prev
  }

  const nowMs = Date.parse(evt.timestamp) || Date.now()

  if (evt.type === "error") {
    const idx = prev.findIndex(
      (s) => (s.stage === evt.stage || s.agent === evt.agent) && s.status !== "done"
    )
    if (idx === -1) {
      return [
        ...prev,
        {
          id: `${evt.stage}-${prev.length}`,
          stage: evt.stage,
          agent: evt.agent ?? undefined,
          status: "error",
          startedAtMs: nowMs,
          endedAtMs: nowMs,
          message: evt.message,
          attempts: [
            {
              attempt: evt.attempt || 1,
              rawOutput: "",
              validationError: evt.message || "Error",
              status: "failed",
            },
          ],
        },
      ]
    }
    return prev.map((s, i) =>
      i === idx
        ? {
            ...s,
            status: "error",
            endedAtMs: nowMs,
            message: evt.message,
            attempts: s.attempts.map((a) =>
              a.attempt === (evt.attempt || 1)
                ? { ...a, validationError: evt.message || a.validationError || "Error", status: "failed" as const }
                : a
            ),
          }
        : s
    )
  }

  const existingIdx = prev.findLastIndex(
    (s) => s.stage === evt.stage && (!evt.agent || !s.agent || s.agent === evt.agent)
  )

  if (evt.type === "stage_start") {
    const nextStage: StageLog = {
      id: `${evt.stage}-${prev.length}`,
      stage: evt.stage,
      agent: evt.agent ?? undefined,
      model: evt.model,
      resumed: evt.resumed,
      status: "running",
      phase: evt.resumed ? undefined : "Loading model / reading prompt...",
      startedAtMs: nowMs,
      message: evt.message,
      attempts: [{ attempt: evt.attempt || 1, rawOutput: "", status: "running" }],
    }
    return [...prev, nextStage]
  }

  if (existingIdx === -1) {
    return prev
  }

  return prev.map((stageLog, i) => {
    if (i !== existingIdx) return stageLog

    if (evt.type === "heartbeat") {
      return {
        ...stageLog,
        phase: evt.phase || stageLog.phase || "Loading model / reading prompt...",
        lastHeartbeatMs: nowMs,
      }
    }

    if (evt.type === "retry") {
      const hasAttempt = stageLog.attempts.some((a) => a.attempt === evt.attempt)
      return {
        ...stageLog,
        status: "retrying",
        phase: "Loading model / reading prompt...",
        message: evt.message,
        attempts: hasAttempt
          ? stageLog.attempts
          : [...stageLog.attempts, { attempt: evt.attempt, rawOutput: "", status: "running" }],
      }
    }

    if (evt.type === "token" || evt.type === "thinking") {
      const text = evt.text ?? ""
      const hasAttempt = stageLog.attempts.some((a) => a.attempt === evt.attempt)
      const attempts = hasAttempt
        ? stageLog.attempts.map((a) => {
            if (a.attempt !== evt.attempt) return a
            return evt.type === "thinking"
              ? { ...a, thinkingOutput: (a.thinkingOutput ?? "") + text }
              : { ...a, rawOutput: a.rawOutput + text }
          })
        : [
            ...stageLog.attempts,
            evt.type === "thinking"
              ? { attempt: evt.attempt, rawOutput: "", thinkingOutput: text, status: "running" as const }
              : { attempt: evt.attempt, rawOutput: text, status: "running" as const },
          ]
      return {
        ...stageLog,
        phase: undefined,
        firstTokenAtMs: stageLog.firstTokenAtMs ?? nowMs,
        attempts,
      }
    }

    if (evt.type === "validation_error") {
      const attempts = stageLog.attempts.map((a) =>
        a.attempt === evt.attempt
          ? { ...a, validationError: evt.error, status: "failed" as const }
          : a
      )
      return { ...stageLog, attempts }
    }

    if (evt.type === "stage_done") {
      const attempts = stageLog.attempts.map((a) =>
        a.attempt === evt.attempt ? { ...a, status: "done" as const } : a
      )
      return {
        ...stageLog,
        status: "done",
        phase: undefined,
        resumed: evt.resumed ?? stageLog.resumed,
        endedAtMs: nowMs,
        durationMs: evt.duration_ms,
        promptTokens: evt.prompt_tokens,
        outputTokens: evt.output_tokens,
        attempts,
      }
    }

    return stageLog
  })
}

export function formatLogsAsText(stages: StageLog[]): string {
  return stages
    .map((stage) => {
      const header = `[${(stage.agent || stage.stage).toUpperCase()}] status=${stage.status}${
        stage.durationMs !== undefined ? ` duration=${stage.durationMs}ms` : ""
      }${
        stage.promptTokens !== undefined || stage.outputTokens !== undefined
          ? ` tokens=${stage.promptTokens ?? 0}in/${stage.outputTokens ?? 0}out`
          : ""
      }`
      const attemptLines = stage.attempts.map((att) => {
        const parts = [`  -- Attempt ${att.attempt} (${att.status}) --`]
        if (att.thinkingOutput) parts.push(`  Thinking: ${att.thinkingOutput}`)
        if (att.rawOutput) parts.push(att.rawOutput)
        if (att.validationError) parts.push(`  Validation Error: ${att.validationError}`)
        return parts.join("\n")
      })
      return [header, ...attemptLines].join("\n")
    })
    .join("\n\n")
}

export function useStreamLogs() {
  const [stages, setStages] = React.useState<StageLog[]>([])
  const [planSteps, setPlanSteps] = React.useState<string[]>([])
  const [affectedAgents, setAffectedAgents] = React.useState<string[]>([])
  const [reviewFindings, setReviewFindings] = React.useState<string[]>([])

  const applyEvent = React.useCallback((evt: StreamEvent) => {
    if (evt.type === "plan") {
      setPlanSteps(evt.plan_steps ?? [])
      setAffectedAgents(evt.affected_agents ?? [])
      return
    }
    if (evt.type === "review_unresolved") {
      setReviewFindings(evt.findings ?? [])
      return
    }
    setStages((prev) => reduceStreamEvent(prev, evt))
  }, [])

  const clear = React.useCallback(() => {
    setStages([])
    setPlanSteps([])
    setAffectedAgents([])
    setReviewFindings([])
  }, [])

  return {
    stages,
    setStages,
    planSteps,
    affectedAgents,
    reviewFindings,
    applyEvent,
    clear,
  }
}
