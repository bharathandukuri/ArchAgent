import * as React from "react"

import { DiagramCanvas } from "@/components/DiagramCanvas"
import { ScaleSummaryGrid } from "@/components/ScaleSummaryGrid"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { HLDNode, ProposalOut, ScaleMetrics } from "@/types/arch"

export function ArchitectureTab({
  hldCode,
  nodes,
  scaleMetrics,
  proposal,
  renderError,
  onSelectNode,
}: {
  hldCode: string
  nodes: HLDNode[]
  scaleMetrics?: ScaleMetrics
  proposal: ProposalOut | null
  renderError: (error: string) => React.ReactNode
  onSelectNode: (node: HLDNode) => void
}) {
  return (
    <div className="space-y-4">
      {scaleMetrics ? <ScaleSummaryGrid scale={scaleMetrics} /> : null}

      <Card>
        <CardHeader className="border-b pb-3">
          <CardTitle className="text-base">High-Level Design (HLD)</CardTitle>
        </CardHeader>
        <CardContent className="p-4">
          <DiagramCanvas
            code={hldCode}
            downloadName="hld-diagram"
            renderError={renderError}
          />
        </CardContent>
      </Card>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Components</h3>
          <span className="text-xs text-muted-foreground">
            Click any component to edit, remove, or ask AI
          </span>
        </div>

        {nodes.length === 0 ? (
          <p className="text-xs text-muted-foreground">No components defined.</p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {nodes.map((node) => {
              const isAdded = proposal?.diff.added_nodes.includes(node.id)
              const isChanged = proposal?.diff.changed_nodes.includes(node.id)
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onSelectNode(node)}
                  className="flex flex-col gap-1 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/60 hover:bg-muted/30"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-sm font-semibold">{node.label}</span>
                    <div className="flex items-center gap-1">
                      {isAdded ? <Badge variant="default">+ Added</Badge> : null}
                      {isChanged ? <Badge variant="secondary">~ Changed</Badge> : null}
                      <Badge variant="outline" className="text-[10px]">
                        {node.technology}
                      </Badge>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {node.id} · {node.kind} · {node.layer}
                  </span>
                  {node.justification ? (
                    <span className="text-xs text-muted-foreground">
                      Basis: {node.justification}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
