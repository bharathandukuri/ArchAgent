import type { StageLog } from "@/types/arch"

export const AGENT_LABELS: Record<string, string> = {
  requirements_analyst: "Requirements Analyst",
  capacity_planner: "Capacity Planner",
  system_architect: "System Architect",
  data_modeler: "Data Modeler",
  flow_designer: "Flow Designer",
  api_designer: "API Designer",
  narrative: "Trade-offs & Risks",
  reviewer: "Reviewer",
  change_agent: "Change Agent",
  scale_plan: "Scale Planner",
  compiler: "Deterministic Compilers",
  scope: "Requirements Analyst",
  operations: "Capacity Planner",
  hld: "System Architect",
  erd: "Data Modeler",
  lld: "Flow Designer",
  api: "API Designer",
  review: "Reviewer",
  refine: "Change Agent",
  compiling: "Deterministic Compilers",
}

export const PIPELINE_STEPS = [
  { agent: "requirements_analyst", label: "Requirements Analyst" },
  { agent: "capacity_planner", label: "Capacity Planner" },
  { agent: "system_architect", label: "System Architect" },
  { agent: "data_modeler", label: "Data Modeler" },
  { agent: "flow_designer", label: "Flow Designer" },
  { agent: "api_designer", label: "API Designer" },
  { agent: "narrative", label: "Trade-offs & Risks" },
  { agent: "reviewer", label: "Reviewer" },
  { agent: "compiler", label: "Compilers" },
]

export function formatStageDuration(stage: StageLog, nowMs: number): string {
  if (stage.durationMs !== undefined) {
    return `${(stage.durationMs / 1000).toFixed(1)}s`
  }
  const end = stage.endedAtMs ?? nowMs
  return `${Math.max(0, (end - stage.startedAtMs) / 1000).toFixed(1)}s`
}
