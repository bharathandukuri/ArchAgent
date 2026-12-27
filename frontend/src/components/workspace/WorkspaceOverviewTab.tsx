import {
  ArrowRightIcon,
  CheckCircle2Icon,
  CpuIcon,
  DatabaseIcon,
  FileCode2Icon,
  FileTextIcon,
  GitBranchIcon,
  ShieldAlertIcon,
} from "lucide-react"

import { ScaleSummaryGrid } from "@/components/ScaleSummaryGrid"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { ArchSpecData, ScaleMetrics } from "@/types/arch"

export type OverviewJumpTab = "hld" | "flows" | "data" | "api" | "assumptions" | "files" | "doc"

function asStringList(val: unknown): string[] {
  if (!Array.isArray(val)) return []
  return val.map((item) => String(item)).filter(Boolean)
}

export function WorkspaceOverviewTab({
  title,
  spec,
  scale,
  flowCount,
  onSelectTab,
}: {
  title: string
  spec?: ArchSpecData
  scale?: ScaleMetrics
  flowCount: number
  onSelectTab: (tab: OverviewJumpTab) => void
}) {
  const nodes = spec?.hld?.nodes ?? []
  const tables = spec?.erd?.tables ?? []
  const endpoints = spec?.api?.endpoints ?? []
  const tradeoffs = asStringList(spec?.tradeoffs)
  const risks = asStringList(spec?.risks)
  const scope = (spec?.scope as Record<string, unknown> | undefined) ?? {}
  const goals = asStringList(scope.goals)

  const quickLinks: { tab: OverviewJumpTab; label: string; stat: string; icon: React.ReactNode }[] = [
    { tab: "hld", label: "Architecture", stat: `${nodes.length} nodes`, icon: <CpuIcon className="size-4 text-primary" /> },
    { tab: "flows", label: "Sequence Flows", stat: `${flowCount} flows`, icon: <GitBranchIcon className="size-4 text-primary" /> },
    { tab: "data", label: "Data Model", stat: `${tables.length} tables`, icon: <DatabaseIcon className="size-4 text-primary" /> },
    { tab: "api", label: "API Spec", stat: `${endpoints.length} endpoints`, icon: <FileCode2Icon className="size-4 text-primary" /> },
    { tab: "doc", label: "Design Doc", stat: "Markdown", icon: <FileTextIcon className="size-4 text-primary" /> },
  ]

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {spec?.summary ? (
          <p className="text-sm leading-relaxed text-muted-foreground">{String(spec.summary)}</p>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {quickLinks.map((item) => (
          <Button
            key={item.tab}
            type="button"
            variant="outline"
            onClick={() => onSelectTab(item.tab)}
            className="h-auto flex-col items-start gap-1 rounded-lg p-3 text-left font-normal hover:border-primary/50"
          >
            <div className="flex w-full items-center justify-between">
              {item.icon}
              <ArrowRightIcon className="size-3.5 text-muted-foreground" />
            </div>
            <span className="mt-1 text-xs font-semibold text-foreground">{item.label}</span>
            <span className="font-mono text-[11px] text-muted-foreground">{item.stat}</span>
          </Button>
        ))}
      </div>

      {scale ? <ScaleSummaryGrid scale={scale} /> : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {goals.length > 0 ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <CheckCircle2Icon className="size-4 text-primary" />
                System Goals
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 text-xs text-muted-foreground">
              <ul className="list-disc space-y-1 pl-4">
                {goals.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}

        {tradeoffs.length > 0 || risks.length > 0 ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <ShieldAlertIcon className="size-4 text-primary" />
                Trade-offs &amp; Risks
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs text-muted-foreground">
              {tradeoffs.length > 0 ? (
                <ul className="list-disc space-y-1 pl-4">
                  {tradeoffs.slice(0, 4).map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              ) : null}
              {risks.length > 0 ? (
                <ul className="list-disc space-y-1 pl-4">
                  {risks.slice(0, 4).map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  )
}
