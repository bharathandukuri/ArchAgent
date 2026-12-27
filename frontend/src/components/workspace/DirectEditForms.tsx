import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

export function DirectEditNodeFields({
  label,
  tech,
  justification,
  responsibilities,
  onLabelChange,
  onTechChange,
  onJustificationChange,
  onResponsibilitiesChange,
}: {
  label: string
  tech: string
  justification: string
  responsibilities: string
  onLabelChange: (v: string) => void
  onTechChange: (v: string) => void
  onJustificationChange: (v: string) => void
  onResponsibilitiesChange: (v: string) => void
}) {
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor="edit-node-label" className="text-xs">
          Label
        </Label>
        <Input id="edit-node-label" value={label} onChange={(e) => onLabelChange(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="edit-node-tech" className="text-xs">
          Technology
        </Label>
        <Input id="edit-node-tech" value={tech} onChange={(e) => onTechChange(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="edit-node-just" className="text-xs">
          Numeric Justification
        </Label>
        <Input
          id="edit-node-just"
          value={justification}
          onChange={(e) => onJustificationChange(e.target.value)}
          placeholder="Required for cache, queue, or worker"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="edit-node-resp" className="text-xs">
          Responsibilities (comma-separated)
        </Label>
        <Input
          id="edit-node-resp"
          value={responsibilities}
          onChange={(e) => onResponsibilitiesChange(e.target.value)}
        />
      </div>
    </>
  )
}

export function DirectEditTableFields({
  description,
  columnsText,
  onDescriptionChange,
  onColumnsTextChange,
}: {
  description: string
  columnsText: string
  onDescriptionChange: (v: string) => void
  onColumnsTextChange: (v: string) => void
}) {
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor="edit-table-desc" className="text-xs">
          Description
        </Label>
        <Input
          id="edit-table-desc"
          value={description}
          onChange={(e) => onDescriptionChange(e.target.value)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="edit-table-cols" className="text-xs">
          Columns (name:type[:pk][:null] per line)
        </Label>
        <Textarea
          id="edit-table-cols"
          value={columnsText}
          onChange={(e) => onColumnsTextChange(e.target.value)}
          className="min-h-[120px] font-mono text-xs"
        />
      </div>
    </>
  )
}

export function DirectEditEndpointFields({
  summary,
  auth,
  onSummaryChange,
  onAuthChange,
}: {
  summary: string
  auth: string
  onSummaryChange: (v: string) => void
  onAuthChange: (v: string) => void
}) {
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor="edit-ep-summary" className="text-xs">
          Summary
        </Label>
        <Input
          id="edit-ep-summary"
          value={summary}
          onChange={(e) => onSummaryChange(e.target.value)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="edit-ep-auth" className="text-xs">
          Auth
        </Label>
        <Input id="edit-ep-auth" value={auth} onChange={(e) => onAuthChange(e.target.value)} />
      </div>
    </>
  )
}
