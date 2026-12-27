import * as React from "react"
import { MessageSquare, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type {
  ColumnSpec,
  EndpointSpec,
  HLDNode,
  MutationBatch,
  TableSpec,
} from "@/types/arch"

export type DirectEditTarget =
  | { type: "node"; node: HLDNode }
  | { type: "table"; table: TableSpec }
  | { type: "endpoint"; endpoint: EndpointSpec }
  | null

export interface DirectEditDialogsProps {
  target: DirectEditTarget
  saving: boolean
  error: string | null
  onClose: () => void
  onSave: (batch: MutationBatch) => Promise<void>
  onAskAi: (prompt: string) => void
}

export function DirectEditDialogs({
  target,
  saving,
  error,
  onClose,
  onSave,
  onAskAi,
}: DirectEditDialogsProps) {
  const [nodeLabel, setNodeLabel] = React.useState("")
  const [nodeTech, setNodeTech] = React.useState("")
  const [nodeJustification, setNodeJustification] = React.useState("")
  const [nodeResponsibilities, setNodeResponsibilities] = React.useState("")

  const [tableDesc, setTableDesc] = React.useState("")
  const [tableColsText, setTableColsText] = React.useState("")

  const [epSummary, setEpSummary] = React.useState("")
  const [epAuth, setEpAuth] = React.useState("")

  React.useEffect(() => {
    if (!target) return
    if (target.type === "node") {
      setNodeLabel(target.node.label)
      setNodeTech(target.node.technology)
      setNodeJustification(target.node.justification ?? "")
      setNodeResponsibilities(target.node.responsibilities.join(", "))
    } else if (target.type === "table") {
      setTableDesc(target.table.description ?? "")
      setTableColsText(
        target.table.columns
          .map((c) => `${c.name}:${c.type}${c.primary_key ? ":pk" : ""}${c.nullable ? ":null" : ""}`)
          .join("\n")
      )
    } else if (target.type === "endpoint") {
      setEpSummary(target.endpoint.summary)
      setEpAuth(target.endpoint.auth ?? "bearer")
    }
  }, [target])

  if (!target) return null

  const title =
    target.type === "node"
      ? `Component: ${target.node.id}`
      : target.type === "table"
        ? `Table: ${target.table.name}`
        : `Endpoint: ${target.endpoint.method} ${target.endpoint.path}`

  const handleAsk = () => {
    const prompt =
      target.type === "node"
        ? `Explain or improve the "${target.node.label}" (${target.node.id}) component.`
        : target.type === "table"
          ? `Review the "${target.table.name}" table schema and suggest improvements.`
          : `Review the "${target.endpoint.method} ${target.endpoint.path}" API endpoint.`
    onClose()
    onAskAi(prompt)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (target.type === "node") {
      await onSave({
        change_summary: `Edited component ${target.node.id}`,
        operations: [
          {
            op: "upsert_node",
            node: {
              ...target.node,
              label: nodeLabel.trim() || target.node.label,
              technology: nodeTech.trim() || target.node.technology,
              justification: nodeJustification.trim() || undefined,
              responsibilities: nodeResponsibilities
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            },
          },
        ],
      })
    } else if (target.type === "table") {
      const parsedCols: ColumnSpec[] = tableColsText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const parts = line.split(":").map((p) => p.trim())
          const name = parts[0] || "id"
          const type = parts[1] || "text"
          const flags = parts.slice(2).map((f) => f.toLowerCase())
          return {
            name,
            type,
            primary_key: flags.includes("pk"),
            nullable: flags.includes("null"),
          }
        })
      await onSave({
        change_summary: `Edited table ${target.table.name}`,
        operations: [
          {
            op: "upsert_table",
            table: {
              ...target.table,
              description: tableDesc.trim(),
              columns: parsedCols.length > 0 ? parsedCols : target.table.columns,
            },
          },
        ],
      })
    } else {
      await onSave({
        change_summary: `Edited endpoint ${target.endpoint.method} ${target.endpoint.path}`,
        operations: [
          {
            op: "upsert_endpoint",
            endpoint: {
              ...target.endpoint,
              summary: epSummary.trim() || target.endpoint.summary,
              auth: epAuth.trim() || "none",
            },
          },
        ],
      })
    }
  }

  const handleRemove = async () => {
    if (target.type === "node") {
      await onSave({
        change_summary: `Removed component ${target.node.id}`,
        operations: [{ op: "remove_node", node_id: target.node.id }],
      })
    } else if (target.type === "table") {
      await onSave({
        change_summary: `Removed table ${target.table.name}`,
        operations: [{ op: "remove_table", table_name: target.table.name }],
      })
    } else {
      await onSave({
        change_summary: `Removed endpoint ${target.endpoint.method} ${target.endpoint.path}`,
        operations: [
          { op: "remove_endpoint", method: target.endpoint.method, path: target.endpoint.path },
        ],
      })
    }
  }

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Direct edits apply immediately and validate on the server without an LLM call.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          {target.type === "node" ? (
            <>
              <div className="space-y-1">
                <Label htmlFor="edit-node-label" className="text-xs">
                  Label
                </Label>
                <Input
                  id="edit-node-label"
                  value={nodeLabel}
                  onChange={(e) => setNodeLabel(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-node-tech" className="text-xs">
                  Technology
                </Label>
                <Input
                  id="edit-node-tech"
                  value={nodeTech}
                  onChange={(e) => setNodeTech(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-node-just" className="text-xs">
                  Numeric Justification
                </Label>
                <Input
                  id="edit-node-just"
                  value={nodeJustification}
                  onChange={(e) => setNodeJustification(e.target.value)}
                  placeholder="Required for cache, queue, or worker"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-node-resp" className="text-xs">
                  Responsibilities (comma-separated)
                </Label>
                <Input
                  id="edit-node-resp"
                  value={nodeResponsibilities}
                  onChange={(e) => setNodeResponsibilities(e.target.value)}
                />
              </div>
            </>
          ) : null}

          {target.type === "table" ? (
            <>
              <div className="space-y-1">
                <Label htmlFor="edit-table-desc" className="text-xs">
                  Description
                </Label>
                <Input
                  id="edit-table-desc"
                  value={tableDesc}
                  onChange={(e) => setTableDesc(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-table-cols" className="text-xs">
                  Columns (name:type[:pk][:null] per line)
                </Label>
                <Textarea
                  id="edit-table-cols"
                  value={tableColsText}
                  onChange={(e) => setTableColsText(e.target.value)}
                  className="min-h-[120px] font-mono text-xs"
                />
              </div>
            </>
          ) : null}

          {target.type === "endpoint" ? (
            <>
              <div className="space-y-1">
                <Label htmlFor="edit-ep-summary" className="text-xs">
                  Summary
                </Label>
                <Input
                  id="edit-ep-summary"
                  value={epSummary}
                  onChange={(e) => setEpSummary(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-ep-auth" className="text-xs">
                  Auth
                </Label>
                <Input
                  id="edit-ep-auth"
                  value={epAuth}
                  onChange={(e) => setEpAuth(e.target.value)}
                />
              </div>
            </>
          ) : null}

          {error ? (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          ) : null}

          <DialogFooter className="flex flex-wrap items-center justify-between gap-2 sm:justify-between">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={saving}
                onClick={() => void handleRemove()}
              >
                <Trash2 className="size-3.5" />
                Remove
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={handleAsk}>
                <MessageSquare className="size-3.5" />
                Ask AI about this
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Saving..." : "Save Edit"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
