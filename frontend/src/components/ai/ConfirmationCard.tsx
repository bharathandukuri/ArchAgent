import { CheckIcon, GitCompareIcon, XIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item"
import type { ProposalOut, SpecDiff } from "@/types/arch"

export interface ConfirmationCardProps {
  proposal: ProposalOut
  accepting: boolean
  onAccept: () => Promise<void> | void
  onDiscard: () => void
}

function summarizeDiff(diff: SpecDiff): { kind: "added" | "changed" | "removed"; label: string }[] {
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

export function ConfirmationCard({
  proposal,
  accepting,
  onAccept,
  onDiscard,
}: ConfirmationCardProps) {
  const diffBadges = summarizeDiff(proposal.diff)

  return (
    <Item variant="outline" className="border-primary/40 bg-primary/5">
      <ItemMedia variant="icon">
        <GitCompareIcon className="text-primary" />
      </ItemMedia>
      <ItemContent>
        <ItemTitle className="flex flex-wrap items-center gap-2">
          <Badge variant="default">Pending Proposal</Badge>
          <span>{proposal.change_summary}</span>
        </ItemTitle>
        <ItemDescription className="line-clamp-none text-foreground/80">
          {proposal.answer}
          {proposal.bottleneck ? ` · Bottleneck: ${proposal.bottleneck}` : ""}
        </ItemDescription>

        {proposal.plan_steps && proposal.plan_steps.length > 0 ? (
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
            {proposal.plan_steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ul>
        ) : null}

        {diffBadges.length > 0 ? (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {diffBadges.map((item, idx) => (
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
        ) : null}
      </ItemContent>
      <ItemActions className="shrink-0">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={accepting}
          onClick={onDiscard}
        >
          <XIcon className="size-3.5" />
          Discard
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={accepting}
          onClick={() => void onAccept()}
        >
          <CheckIcon className="size-3.5" />
          {accepting ? "Saving..." : "Accept"}
        </Button>
      </ItemActions>
    </Item>
  )
}
