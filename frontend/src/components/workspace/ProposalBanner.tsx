import { Check, GitCompare, X } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { ProposalOut, SpecDiff } from "@/types/arch"

export interface ProposalBannerProps {
  proposal: ProposalOut
  accepting: boolean
  onAccept: () => Promise<void> | void
  onDiscard: () => void
}

function diffItems(diff: SpecDiff): { kind: "added" | "changed" | "removed"; label: string }[] {
  const out: { kind: "added" | "changed" | "removed"; label: string }[] = []
  for (const id of diff.added_nodes) out.push({ kind: "added", label: `Node: ${id}` })
  for (const id of diff.changed_nodes) out.push({ kind: "changed", label: `Node: ${id}` })
  for (const id of diff.removed_nodes) out.push({ kind: "removed", label: `Node: ${id}` })
  for (const t of diff.added_tables) out.push({ kind: "added", label: `Table: ${t}` })
  for (const t of diff.changed_tables) out.push({ kind: "changed", label: `Table: ${t}` })
  for (const t of diff.removed_tables) out.push({ kind: "removed", label: `Table: ${t}` })
  for (const ep of diff.added_endpoints) out.push({ kind: "added", label: `API: ${ep}` })
  for (const ep of diff.changed_endpoints) out.push({ kind: "changed", label: `API: ${ep}` })
  for (const ep of diff.removed_endpoints) out.push({ kind: "removed", label: `API: ${ep}` })
  for (const sc of diff.scale_changes) out.push({ kind: "changed", label: sc })
  return out
}

export function ProposalBanner({
  proposal,
  accepting,
  onAccept,
  onDiscard,
}: ProposalBannerProps) {
  const items = diffItems(proposal.diff)

  return (
    <Card className="border-primary/40 bg-primary/5">
      <CardHeader className="flex flex-col gap-2 border-b border-primary/20 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default">Pending Proposal</Badge>
            <CardTitle className="text-sm font-semibold">{proposal.change_summary}</CardTitle>
          </div>
          <p className="text-xs text-muted-foreground">{proposal.answer}</p>
          {proposal.bottleneck ? (
            <p className="text-xs font-medium text-foreground">
              Bottleneck: {proposal.bottleneck}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={accepting}
            onClick={onDiscard}
          >
            <X className="size-3.5" />
            Discard
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={accepting}
            onClick={() => void onAccept()}
          >
            <Check className="size-3.5" />
            {accepting ? "Saving..." : "Accept"}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-2 p-3">
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <GitCompare className="size-3.5" />
          <span>
            Previewing changes on top of v{proposal.base_version_num} (diagrams highlight added
            &amp; changed items)
          </span>
        </div>

        {items.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {items.map((item, idx) => (
              <Badge
                key={`${item.kind}-${item.label}-${idx}`}
                variant={
                  item.kind === "removed"
                    ? "destructive"
                    : item.kind === "added"
                      ? "default"
                      : "secondary"
                }
                className="font-mono text-[11px]"
              >
                {item.kind === "added" ? "+ " : item.kind === "removed" ? "- " : "~ "}
                {item.label}
              </Badge>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Metadata or scale metrics updated.</p>
        )}
      </CardContent>
    </Card>
  )
}
