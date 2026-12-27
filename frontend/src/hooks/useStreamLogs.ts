import * as React from "react"

import type { StageLog, StreamEvent } from "@/types/arch"

export function reduceStreamEvent(prev: StageLog[], evt: StreamEvent): StageLog[] {
  if (evt.type === "complete") {
    return prev
  }

  const nowMs = Date.parse(evt.timestamp) || Date.now()

  if (evt.type === "error") {
    const idx = prev.findIndex((s) => s.stage === evt.stage && s.status !== "done")
    if (idx === -1) {
      return [
        ...prev,
        {
          id: `${evt.stage}-${prev.length}`,
          stage: evt.stage,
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
          }
        : s
    )
  }

  const existingIdx = prev.findLastIndex((s) => s.stage === evt.stage)

  if (evt.type === "stage_start") {
    const nextStage: StageLog = {
      id: `${evt.stage}-${prev.length}`,
      stage: evt.stage,
      status: "running",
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

    if (evt.type === "retry") {
      const hasAttempt = stageLog.attempts.some((a) => a.attempt === evt.attempt)
      return {
        ...stageLog,
        status: "retrying",
        message: evt.message,
        attempts: hasAttempt
          ? stageLog.attempts
          : [...stageLog.attempts, { attempt: evt.attempt, rawOutput: "", status: "running" }],
      }
    }

    if (evt.type === "token") {
      const text = evt.text ?? ""
      const hasAttempt = stageLog.attempts.some((a) => a.attempt === evt.attempt)
      const attempts = hasAttempt
        ? stageLog.attempts.map((a) =>
            a.attempt === evt.attempt ? { ...a, rawOutput: a.rawOutput + text } : a
          )
        : [...stageLog.attempts, { attempt: evt.attempt, rawOutput: text, status: "running" as const }]
      return { ...stageLog, attempts }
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
      const header = `[${stage.stage.toUpperCase()}] status=${stage.status}${
        stage.durationMs !== undefined ? ` duration=${stage.durationMs}ms` : ""
      }${
        stage.promptTokens !== undefined || stage.outputTokens !== undefined
          ? ` tokens=${stage.promptTokens ?? 0}in/${stage.outputTokens ?? 0}out`
          : ""
      }`
      const attemptLines = stage.attempts.map((att) => {
        const parts = [`  -- Attempt ${att.attempt} (${att.status}) --`]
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

  const applyEvent = React.useCallback((evt: StreamEvent) => {
    setStages((prev) => reduceStreamEvent(prev, evt))
  }, [])

  const clear = React.useCallback(() => {
    setStages([])
  }, [])

  return { stages, applyEvent, clear }
}
