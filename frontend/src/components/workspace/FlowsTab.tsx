import * as React from "react"

import { DiagramCanvas } from "@/components/DiagramCanvas"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { SequenceDiagramArtifact } from "@/types/arch"

export function FlowsTab({
  diagrams,
  seqCodes,
  seqIndex,
  onSelectIndex,
  renderError,
}: {
  diagrams: SequenceDiagramArtifact[]
  seqCodes: string[]
  seqIndex: number
  onSelectIndex: (index: number) => void
  renderError: (error: string) => React.ReactNode
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
        <CardTitle className="text-base">Sequence Flows (LLD)</CardTitle>
        <div className="flex flex-wrap gap-1.5">
          {diagrams.map((flow, idx) => (
            <Button
              key={flow.name}
              type="button"
              size="xs"
              variant={seqIndex === idx ? "secondary" : "outline"}
              onClick={() => onSelectIndex(idx)}
            >
              {flow.name}
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="p-4">
        {seqCodes[seqIndex] ? (
          <DiagramCanvas
            code={seqCodes[seqIndex]}
            downloadName={`sequence-${seqIndex + 1}`}
            renderError={renderError}
          />
        ) : (
          <p className="text-sm text-muted-foreground">No sequence flows available.</p>
        )}
      </CardContent>
    </Card>
  )
}
