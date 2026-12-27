import * as React from "react"
import { DownloadIcon, FolderTreeIcon } from "lucide-react"

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/code-block"
import { Button, buttonVariants } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { buildFileTree, FileTreeNode } from "@/components/workspace/FileTreeNav"
import { useHighlightedCode } from "@/hooks/use-highlighted-code"
import { getProjectFilesZipUrl } from "@/lib/api"
import { downloadTextFile } from "@/lib/presets"
import type { ProjectFilesResponse } from "@/types/arch"

export interface FilesViewProps {
  projectId: string
  filesData: ProjectFilesResponse | null
  loading: boolean
  error: string | null
  selectedFilePath: string | null
  onSelectFile: (path: string) => void
  onRetry: () => void
}

export function FilesView({
  projectId,
  filesData,
  loading,
  error,
  selectedFilePath,
  onSelectFile,
  onRetry,
}: FilesViewProps) {
  const [treeSheetOpen, setTreeSheetOpen] = React.useState(false)

  const files = filesData?.files ?? []
  const activeFile = files.find((f) => f.path === selectedFilePath) ?? files[0] ?? null
  const highlightedLines = useHighlightedCode(
    activeFile?.content ?? "",
    activeFile?.language ?? "text"
  )
  const treeNodes = React.useMemo(() => buildFileTree(files), [files])

  React.useEffect(() => {
    if (!selectedFilePath && activeFile) {
      onSelectFile(activeFile.path)
    }
  }, [selectedFilePath, activeFile, onSelectFile])

  if (loading && !filesData) {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
        <Skeleton className="h-64 rounded-lg" />
        <Skeleton className="h-96 rounded-lg" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive">
        <p>{error}</p>
        <Button type="button" size="xs" variant="outline" className="mt-2" onClick={onRetry}>
          Retry
        </Button>
      </div>
    )
  }

  if (!filesData || files.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>No compiled files</EmptyTitle>
          <EmptyDescription>No compiled files available for this version.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  const treeContent = (
    <div className="space-y-3">
      <div className="flex flex-col gap-0.5" role="tree" aria-label="Project file tree">
        {treeNodes.map((node) => (
          <FileTreeNode
            key={node.path}
            node={node}
            selectedPath={activeFile?.path ?? ""}
            onSelect={(path) => {
              onSelectFile(path)
              setTreeSheetOpen(false)
            }}
          />
        ))}
      </div>

      {filesData.removed_files.length > 0 ? (
        <div className="space-y-1 border-t pt-2.5 text-xs">
          <p className="font-medium text-destructive">
            Removed ({filesData.removed_files.length})
          </p>
          <ul className="space-y-1 font-mono text-[11px] text-destructive/90">
            {filesData.removed_files.map((rm) => (
              <li key={rm} className="truncate">
                - {rm}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="md:hidden"
            onClick={() => setTreeSheetOpen(true)}
          >
            <FolderTreeIcon className="size-3.5" />
            Files
          </Button>
          <span className="text-muted-foreground">
            Read-only compiled bundle for v{filesData.version_num}
            {filesData.compared_to_version_num !== null
              ? ` (diff vs v${filesData.compared_to_version_num})`
              : ""}
          </span>
        </div>

        <a
          href={getProjectFilesZipUrl(projectId, filesData.version_num)}
          download={`${filesData.project_slug}-v${filesData.version_num}.zip`}
          className={buttonVariants({ variant: "outline", size: "xs" })}
        >
          <DownloadIcon className="size-3.5" />
          Download all (.zip)
        </a>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[270px_minmax(0,1fr)]">
        <ScrollArea className="hidden max-h-[620px] rounded-lg border bg-card p-2 md:block">
          {treeContent}
        </ScrollArea>

        <Sheet open={treeSheetOpen} onOpenChange={setTreeSheetOpen}>
          <SheetContent side="left" className="w-[280px] overflow-y-auto p-4">
            <SheetHeader className="px-0 pt-0 pb-2">
              <SheetTitle>Project Files</SheetTitle>
            </SheetHeader>
            {treeContent}
          </SheetContent>
        </Sheet>

        {activeFile ? (
          <CodeBlock className="max-h-[620px] bg-muted/25 dark:bg-muted/15">
            <CodeBlockHeader className="border-b border-border/60 bg-muted/40 px-3 py-1.5 pt-1.5">
              <CodeBlockTitle className="font-mono text-xs text-muted-foreground">
                {activeFile.path}
              </CodeBlockTitle>
              <CodeBlockActions className="static opacity-100">
                <CodeBlockCopyButton value={activeFile.content} />
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Download ${activeFile.name}`}
                  onClick={() => downloadTextFile(activeFile.name, activeFile.content)}
                >
                  <DownloadIcon className="size-3.5" />
                </Button>
              </CodeBlockActions>
            </CodeBlockHeader>
            <CodeBlockContent lineNumbers className="max-h-[560px] text-xs leading-relaxed">
              {highlightedLines.map((line, idx) => (
                <CodeBlockLine key={idx}>{line}</CodeBlockLine>
              ))}
            </CodeBlockContent>
          </CodeBlock>
        ) : null}
      </div>
    </div>
  )
}
