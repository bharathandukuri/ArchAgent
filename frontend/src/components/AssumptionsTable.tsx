import * as React from "react"
import { Calculator } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { OperationSpec, ScaleMetrics } from "@/types/arch"

export interface AssumptionsTableProps {
  scale: ScaleMetrics
  operations: OperationSpec[]
  saving: boolean
  onSave: (payload: {
    dau: number
    operations: OperationSpec[]
    retention_years: number
    p99_latency_ms: number
  }) => Promise<void>
}

export function AssumptionsTable({
  scale,
  operations,
  saving,
  onSave,
}: AssumptionsTableProps) {
  const [dau, setDau] = React.useState(scale.dau)
  const [retention, setRetention] = React.useState(scale.retention_years)
  const [p99, setP99] = React.useState(scale.p99_latency_ms)
  const [opsDraft, setOpsDraft] = React.useState<OperationSpec[]>(operations)

  React.useEffect(() => {
    setDau(scale.dau)
    setRetention(scale.retention_years)
    setP99(scale.p99_latency_ms)
    setOpsDraft(operations)
  }, [scale, operations])

  const previewStats = React.useMemo(() => {
    if (opsDraft.length === 0) {
      return { avgRps: scale.avg_rps, peakRps: scale.peak_rps, dailyGb: scale.daily_storage_gb ?? 0 }
    }
    const totalCallsDay = opsDraft.reduce((sum, op) => sum + op.calls_per_user_per_day * dau, 0)
    const avgRps = Math.max(Number((totalCallsDay / 86400).toFixed(2)), 0.01)
    const peakRps = Number((avgRps * (scale.peak_multiplier ?? 4)).toFixed(2))
    const dailyWriteKb = opsDraft
      .filter((op) => op.kind === "write")
      .reduce((sum, op) => sum + op.calls_per_user_per_day * dau * op.payload_kb, 0)
    const dailyGb = Number((dailyWriteKb / (1024 * 1024)).toFixed(4))
    return { avgRps, peakRps, dailyGb }
  }, [opsDraft, dau, scale])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    await onSave({
      dau: Math.max(1, dau),
      operations: opsDraft,
      retention_years: Math.max(1, retention),
      p99_latency_ms: Math.max(1, p99),
    })
  }

  return (
    <Card>
      <CardHeader className="border-b pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Calculator className="size-4" />
          Traffic Assumptions &amp; Derived Numbers
        </CardTitle>
      </CardHeader>
      <CardContent className="p-4">
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="assump-dau" className="text-xs">
                DAU ({scale.provenance?.dau ?? "assumed"})
              </Label>
              <Input
                id="assump-dau"
                type="number"
                min={1}
                value={dau}
                onChange={(e) => setDau(Math.max(1, Number(e.target.value) || 1))}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="assump-ret" className="text-xs">
                Retention (years)
              </Label>
              <Input
                id="assump-ret"
                type="number"
                min={1}
                value={retention}
                onChange={(e) => setRetention(Math.max(1, Number(e.target.value) || 1))}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="assump-p99" className="text-xs">
                p99 Latency (ms)
              </Label>
              <Input
                id="assump-p99"
                type="number"
                min={1}
                value={p99}
                onChange={(e) => setP99(Math.max(1, Number(e.target.value) || 1))}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2 text-xs">
            <span>
              Derived Avg RPS: <strong className="font-mono">{previewStats.avgRps}</strong>
            </span>
            <span>
              Derived Peak RPS: <strong className="font-mono">{previewStats.peakRps}</strong>
            </span>
            <span>
              Daily Storage Growth: <strong className="font-mono">{previewStats.dailyGb} GB/day</strong>
            </span>
            <Badge variant="secondary">No LLM call</Badge>
          </div>

          {opsDraft.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/40">
                  <tr>
                    <th className="px-3 py-2 font-medium">Operation</th>
                    <th className="px-3 py-2 font-medium">Actor</th>
                    <th className="px-3 py-2 font-medium">Kind</th>
                    <th className="px-3 py-2 font-medium">Calls / User / Day</th>
                    <th className="px-3 py-2 font-medium">Payload (KB)</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {opsDraft.map((op, idx) => (
                    <tr key={op.id}>
                      <td className="px-3 py-2 font-medium">
                        <div>{op.name}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">{op.id}</div>
                      </td>
                      <td className="px-3 py-2">{op.actor}</td>
                      <td className="px-3 py-2">
                        <Badge variant={op.kind === "write" ? "default" : "secondary"}>
                          {op.kind}
                        </Badge>
                      </td>
                      <td className="px-3 py-2">
                        <Input
                          type="number"
                          step="0.1"
                          min={0.01}
                          aria-label={`Calls per day for ${op.id}`}
                          value={op.calls_per_user_per_day}
                          onChange={(e) => {
                            const val = Math.max(0.01, Number(e.target.value) || 0.01)
                            setOpsDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, calls_per_user_per_day: val } : item
                              )
                            )
                          }}
                          className="h-7 w-24 text-xs"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <Input
                          type="number"
                          step="0.1"
                          min={0.1}
                          aria-label={`Payload KB for ${op.id}`}
                          value={op.payload_kb}
                          onChange={(e) => {
                            const val = Math.max(0.1, Number(e.target.value) || 0.1)
                            setOpsDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, payload_kb: val } : item
                              )
                            )
                          }}
                          className="h-7 w-24 text-xs"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          <Button type="submit" disabled={saving}>
            <Calculator className="size-3.5" />
            {saving ? "Recalculating..." : "Recalculate & Save Version"}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
