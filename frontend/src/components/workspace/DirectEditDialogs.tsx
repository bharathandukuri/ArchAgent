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
import {
  DirectEditEndpointFields,
  DirectEditNodeFields,
  DirectEditTableFields,
} from "@/components/workspace/DirectEditForms"
import {
  buildAskAiPrompt,
  buildRemoveBatch,
  buildUpsertBatch,
  type DirectEditTarget,
} from "@/components/workspace/directEditMutations"
import type { MutationBatch } from "@/types/arch"

export type { DirectEditTarget }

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
    } else {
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

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Direct edits apply immediately and validate on the server without an LLM call.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void onSave(
              buildUpsertBatch(target, {
                nodeLabel,
                nodeTech,
                nodeJustification,
                nodeResponsibilities,
                tableDesc,
                tableColsText,
                epSummary,
                epAuth,
              })
            )
          }}
          className="space-y-3"
        >
          {target.type === "node" ? (
            <DirectEditNodeFields
              label={nodeLabel}
              tech={nodeTech}
              justification={nodeJustification}
              responsibilities={nodeResponsibilities}
              onLabelChange={setNodeLabel}
              onTechChange={setNodeTech}
              onJustificationChange={setNodeJustification}
              onResponsibilitiesChange={setNodeResponsibilities}
            />
          ) : target.type === "table" ? (
            <DirectEditTableFields
              description={tableDesc}
              columnsText={tableColsText}
              onDescriptionChange={setTableDesc}
              onColumnsTextChange={setTableColsText}
            />
          ) : (
            <DirectEditEndpointFields
              summary={epSummary}
              auth={epAuth}
              onSummaryChange={setEpSummary}
              onAuthChange={setEpAuth}
            />
          )}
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
                onClick={() => void onSave(buildRemoveBatch(target))}
              >
                <Trash2 className="size-3.5" />
                Remove
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const prompt = buildAskAiPrompt(target)
                  onClose()
                  onAskAi(prompt)
                }}
              >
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
