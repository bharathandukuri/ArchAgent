import * as React from "react"

import { reduceStreamEvent } from "@/hooks/useStreamLogs"
import type { ProjectStatus, StageLog, StreamEvent } from "@/types/arch"

const STAGE_PROGRESS: Record<string, number> = {
  scope: 15,
  operations: 30,
  hld: 45,
  erd: 60,
  lld: 72,
  api: 84,
  narrative: 92,
  review: 96,
  compiling: 100,
  refine: 90,
  scale_plan: 90,
}

export interface RunStreamSnapshot {
  runId: string | null
  status: ProjectStatus | null
  isRunning: boolean
  progress: number
  currentAgent: string | null
  failedAgent: string | null
  errorMessage: string | null
  stages: StageLog[]
  planSteps: string[]
  affectedAgents: string[]
  reviewFindings: string[]
  lastSeq: number
  lastEventAtMs: number | null
}

const EMPTY_SNAPSHOT: RunStreamSnapshot = {
  runId: null,
  status: null,
  isRunning: false,
  progress: 0,
  currentAgent: null,
  failedAgent: null,
  errorMessage: null,
  stages: [],
  planSteps: [],
  affectedAgents: [],
  reviewFindings: [],
  lastSeq: 0,
  lastEventAtMs: null,
}

export class RunStreamStore {
  private snapshot: RunStreamSnapshot = EMPTY_SNAPSHOT
  private listeners = new Set<() => void>()
  private rafId: number | null = null

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): RunStreamSnapshot => this.snapshot

  private emitImmediate() {
    if (this.rafId !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    for (const listener of this.listeners) {
      listener()
    }
  }

  private scheduleNotify() {
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      this.emitImmediate()
      return
    }
    if (this.rafId !== null) return
    this.rafId = window.requestAnimationFrame(() => {
      this.rafId = null
      for (const listener of this.listeners) {
        listener()
      }
    })
  }

  dispose() {
    if (this.rafId !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    this.listeners.clear()
  }

  clear() {
    this.snapshot = { ...EMPTY_SNAPSHOT }
    this.emitImmediate()
  }

  setMeta(meta: Partial<RunStreamSnapshot>) {
    this.snapshot = { ...this.snapshot, ...meta }
    this.emitImmediate()
  }

  applyEvent(evt: StreamEvent) {
    const nowMs = Date.now()
    const seq = typeof evt.seq === "number" ? evt.seq : this.snapshot.lastSeq
    if (evt.type === "plan") {
      this.snapshot = {
        ...this.snapshot,
        planSteps: evt.plan_steps ?? [],
        affectedAgents: evt.affected_agents ?? [],
        lastSeq: Math.max(this.snapshot.lastSeq, seq),
        lastEventAtMs: nowMs,
      }
      this.emitImmediate()
      return
    }
    if (evt.type === "review_unresolved") {
      this.snapshot = {
        ...this.snapshot,
        reviewFindings: evt.findings ?? [],
        lastSeq: Math.max(this.snapshot.lastSeq, seq),
        lastEventAtMs: nowMs,
      }
      this.emitImmediate()
      return
    }

    const nextStages = reduceStreamEvent(this.snapshot.stages, evt)
    let nextProgress = this.snapshot.progress
    let nextAgent = this.snapshot.currentAgent
    let nextStatus = this.snapshot.status
    let nextError = this.snapshot.errorMessage
    let nextFailed = this.snapshot.failedAgent
    let nextRunning = this.snapshot.isRunning

    if (evt.type === "stage_start" || evt.type === "retry") {
      nextStatus = "generating"
      nextRunning = true
      nextAgent = evt.agent ?? evt.stage ?? nextAgent
    } else if (evt.type === "stage_done") {
      const pct = STAGE_PROGRESS[evt.stage]
      if (pct !== undefined) nextProgress = Math.max(nextProgress, pct)
    } else if (evt.type === "error") {
      nextRunning = false
      nextStatus = "failed"
      nextFailed = evt.agent ?? nextAgent
      nextError = evt.message ?? "Run failed"
    } else if (evt.type === "complete") {
      nextRunning = false
      nextProgress = 100
      nextStatus = "ready"
    }

    this.snapshot = {
      ...this.snapshot,
      stages: nextStages,
      progress: nextProgress,
      currentAgent: nextAgent,
      status: nextStatus,
      errorMessage: nextError,
      failedAgent: nextFailed,
      isRunning: nextRunning,
      lastSeq: Math.max(this.snapshot.lastSeq, seq),
      lastEventAtMs: nowMs,
    }

    if (evt.type === "token" || evt.type === "thinking" || evt.type === "heartbeat") {
      this.scheduleNotify()
    } else {
      this.emitImmediate()
    }
  }
}

export function createRunStreamStore(): RunStreamStore {
  return new RunStreamStore()
}

export function useRunStreamSnapshot(store: RunStreamStore): RunStreamSnapshot {
  return React.useSyncExternalStore(store.subscribe, store.getSnapshot)
}
