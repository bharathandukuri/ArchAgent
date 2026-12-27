import * as React from "react"
import { ChevronDownIcon, ChevronRightIcon, SlidersHorizontalIcon } from "lucide-react"

import { Checkbox } from "@/components/ui/checkbox"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { ScaleMetrics } from "@/types/arch"

export function ScaleOverridePanel({
  enabled,
  onEnabledChange,
  scale,
  onScaleChange,
}: {
  enabled: boolean
  onEnabledChange: (next: boolean) => void
  scale: ScaleMetrics
  onScaleChange: React.Dispatch<React.SetStateAction<ScaleMetrics>>
}) {
  const [open, setOpen] = React.useState(false)

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border bg-card">
      <CollapsibleTrigger className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium hover:bg-muted/40">
        <span className="flex items-center gap-2">
          {open ? (
            <ChevronDownIcon className="size-3.5 text-muted-foreground" />
          ) : (
            <ChevronRightIcon className="size-3.5 text-muted-foreground" />
          )}
          <SlidersHorizontalIcon className="size-3.5 text-muted-foreground" />
          Optional Scale Constraints
        </span>
        <span className="text-muted-foreground">
          {enabled ? "Overrides active" : "Auto-estimated"}
        </span>
      </CollapsibleTrigger>

      <CollapsibleContent className="space-y-3 border-t p-3.5">
        <label className="flex cursor-pointer items-center gap-2 text-xs">
          <Checkbox
            checked={enabled}
            onCheckedChange={(checked) => onEnabledChange(Boolean(checked))}
          />
          <span>Override estimated scale numbers with the values below</span>
        </label>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="space-y-1">
            <Label htmlFor="scale-dau" className="text-xs">
              DAU
            </Label>
            <Input
              id="scale-dau"
              type="number"
              value={scale.dau}
              onChange={(e) =>
                onScaleChange((s) => ({ ...s, dau: Number(e.target.value) || 1 }))
              }
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="scale-retention" className="text-xs">
              Retention (yrs)
            </Label>
            <Input
              id="scale-retention"
              type="number"
              value={scale.retention_years}
              onChange={(e) =>
                onScaleChange((s) => ({
                  ...s,
                  retention_years: Number(e.target.value) || 1,
                }))
              }
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="scale-p99" className="text-xs">
              p99 Latency (ms)
            </Label>
            <Input
              id="scale-p99"
              type="number"
              value={scale.p99_latency_ms}
              onChange={(e) =>
                onScaleChange((s) => ({
                  ...s,
                  p99_latency_ms: Number(e.target.value) || 10,
                }))
              }
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="scale-sla" className="text-xs">
              Availability SLA
            </Label>
            <Input
              id="scale-sla"
              value={scale.availability_sla}
              onChange={(e) =>
                onScaleChange((s) => ({ ...s, availability_sla: e.target.value }))
              }
              className="h-8 text-xs"
            />
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
