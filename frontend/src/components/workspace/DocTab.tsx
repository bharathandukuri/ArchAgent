import * as React from "react"
import { AlertTriangleIcon, CopyIcon, DownloadIcon } from "lucide-react"

import { MarkdownPreview, toggleTaskAtLine } from "@/components/markdown-preview"
import {
  LinkDialog,
  MarkdownStatusBar,
  MarkdownToolbar,
  useTextareaMarkdownAdapter,
} from "@/components/markdown-toolbar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"

export function DocTab({
  markdownDraft,
  hasUnsavedDocEdits,
  onChangeDraft,
  onResetDraft,
  onCopyMarkdown,
  onDownloadMarkdown,
}: {
  markdownDraft: string
  hasUnsavedDocEdits: boolean
  onChangeDraft: (next: string) => void
  onResetDraft: () => void
  onCopyMarkdown: () => void
  onDownloadMarkdown: () => void
}) {
  const [docMode, setDocMode] = React.useState<"preview" | "edit" | "split">("preview")
  const [linkDialogOpen, setLinkDialogOpen] = React.useState(false)
  const editorRef = React.useRef<HTMLTextAreaElement>(null)

  const { adapter, stats, onChange: handleMarkdownChange, textareaProps } =
    useTextareaMarkdownAdapter({
      ref: editorRef,
      value: markdownDraft,
      onChange: onChangeDraft,
      onOpenLink: () => setLinkDialogOpen(true),
    })

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base">Design Document</CardTitle>
          {hasUnsavedDocEdits ? (
            <Badge variant="outline" className="border-amber-500/60 text-amber-600">
              Local scratch edits (not saved to server)
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(["preview", "split", "edit"] as const).map((m) => (
            <Button
              key={m}
              type="button"
              size="xs"
              variant={docMode === m ? "secondary" : "ghost"}
              onClick={() => setDocMode(m)}
              className="capitalize"
            >
              {m}
            </Button>
          ))}
          {hasUnsavedDocEdits ? (
            <Button type="button" size="xs" variant="ghost" onClick={onResetDraft}>
              Reset
            </Button>
          ) : null}
          <Button type="button" size="xs" variant="outline" onClick={onCopyMarkdown}>
            <CopyIcon className="size-3" />
            Copy
          </Button>
          <Button type="button" size="xs" variant="outline" onClick={onDownloadMarkdown}>
            <DownloadIcon className="size-3" />
            Download .md
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 p-4">
        {docMode !== "preview" ? (
          <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-amber-600" />
            <span>
              Edits here are temporary scratch notes and are <strong>not saved to the server</strong>.
              Export or use the AI assistant to persist changes as a version.
            </span>
          </div>
        ) : null}

        <div className={docMode === "split" ? "grid grid-cols-1 gap-4 lg:grid-cols-2" : ""}>
          {docMode !== "preview" ? (
            <div className="overflow-hidden rounded-lg border bg-background">
              <MarkdownToolbar
                adapter={adapter}
                toolbar="simple"
                onOpenLinkDialog={() => setLinkDialogOpen(true)}
              />
              <Textarea
                ref={editorRef}
                aria-label="Markdown editor"
                value={markdownDraft}
                onChange={(e) => handleMarkdownChange(e.target.value)}
                {...textareaProps}
                className="min-h-[500px] resize-y rounded-none border-0 font-mono text-xs focus-visible:ring-0"
              />
              <MarkdownStatusBar stats={stats} />
              <LinkDialog
                open={linkDialogOpen}
                onOpenChange={setLinkDialogOpen}
                onSubmit={(linkMarkdown) => adapter.insertText(linkMarkdown)}
              />
            </div>
          ) : null}

          {docMode !== "edit" ? (
            <div className="rounded-lg border bg-background">
              <MarkdownPreview
                content={markdownDraft}
                compact
                typesetClassName="typeset-docs max-w-none"
                onToggleTask={(line) => onChangeDraft(toggleTaskAtLine(markdownDraft, line))}
              />
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
