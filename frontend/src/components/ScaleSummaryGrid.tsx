import { Badge } from "@/components/ui/badge"
import type { ScaleMetrics } from "@/types/arch"

export function ScaleSummaryGrid({ scale }: { scale: ScaleMetrics }) {
  const assumed = new Set(scale.assumed_fields ?? [])

  const items: { key: keyof ScaleMetrics; label: string; value: string }[] = [
    { key: "dau", label: "DAU", value: scale.dau.toLocaleString() },
    { key: "avg_rps", label: "Avg RPS", value: `${scale.avg_rps.toLocaleString()} req/s` },
    { key: "peak_rps", label: "Peak RPS", value: `${scale.peak_rps.toLocaleString()} req/s` },
    { key: "read_write_ratio", label: "Read : Write", value: scale.read_write_ratio },
    { key: "avg_payload_kb", label: "Avg Payload", value: `${scale.avg_payload_kb} KB` },
    { key: "retention_years", label: "Retention", value: `${scale.retention_years} yrs` },
    { key: "p99_latency_ms", label: "p99 Latency", value: `< ${scale.p99_latency_ms} ms` },
    { key: "availability_sla", label: "Availability", value: scale.availability_sla },
  ]

  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      {items.map((item) => {
        const isAssumed = assumed.has(item.key)
        return (
          <div
            key={item.key}
            className="flex flex-col justify-between rounded-lg border bg-card p-3"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs text-muted-foreground">{item.label}</span>
              {isAssumed ? (
                <Badge variant="outline" className="text-[10px]">
                  Assumed
                </Badge>
              ) : null}
            </div>
            <span className="mt-1 font-mono text-sm font-semibold">{item.value}</span>
          </div>
        )
      })}
    </div>
  )
}
