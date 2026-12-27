import * as React from "react"
import {
  ChevronRightIcon,
  DownloadIcon,
  FileIcon,
  FolderIcon,
  FolderTreeIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useHighlightedCode } from "@/hooks/use-highlighted-code"
import { getProjectFilesZipUrl } from "@/lib/api"
import { downloadTextFile } from "@/lib/presets"
import type { ProjectFileItem, ProjectFilesResponse } from "@/types/arch"

type TreeNode =
  | { type: "file"; name: string; path: string; file: ProjectFileItem }
  | { type: "folder"; name: string; path: string; children: TreeNode[] }

function buildFileTree(files: ProjectFileItem[]): TreeNode[] {
  interface MutableFolder {
    name: string
    path: string
    folders: Record<string, MutableFolder>
    files: ProjectFileItem[]
  }
  const root: MutableFolder = { name: "", path: "", folders: {}, files: [] }

  for (const file of files) {
    const parts = file.path.split("/").filter(Boolean)
    let cur = root
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i]
      const nextPath = cur.path ? `${cur.path}/${seg}` : seg
      if (!cur.folders[seg]) {
        cur.folders[seg] = { name: seg, path: nextPath, folders: {}, files: [] }
      }
      cur = cur.folders[seg]
    }
    cur.files.push(file)
  }

  const toNodes = (folder: MutableFolder): TreeNode[] => {
    const folderNodes: TreeNode[] = Object.values(folder.folders).map((sub) => ({
      type: "folder",
      name: sub.name,
      path: sub.path,
      children: toNodes(sub),
    }))
    const fileNodes: TreeNode[] = folder.files.map((f) => ({
      type: "file",
      name: f.name,
      path: f.path,
      file: f,
    }))
    return [...folderNodes, ...fileNodes]
  }

  return toNodes(root)
}

function FileTreeNode({
  node,
  selectedPath,
  onSelect,
}: {
  node: TreeNode
  selectedPath: string
  onSelect: (path: string) => void
}) {
  if (node.type === "folder") {
    return (
      <Collapsible defaultOpen>
        <CollapsibleTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="group/button w-full justify-start gap-1.5 font-normal"
            />
          }
        >
          <ChevronRightIcon className="size-3.5 transition-transform group-aria-expanded/button:rotate-90" />
          <FolderIcon className="size-3.5 text-muted-foreground" />
          <span className="truncate">{node.name}</span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="ml-3 flex flex-col border-l pl-1">
            {node.children.map((child) => (
              <FileTreeNode
                key={child.path}
                node={child}
                selectedPath={selectedPath}
                onSelect={onSelect}
              />
            ))}
          </div>
        </CollapsibleContent>
      </Collapsible>
    )
  }

  const isSelected = node.path === selectedPath
  return (
    <Button
      type="button"
      variant={isSelected ? "secondary" : "ghost"}
      size="sm"
      onClick={() => onSelect(node.path)}
      className="w-full justify-between gap-1.5 pl-6 font-mono text-xs font-normal"
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{node.name}</span>
      </span>
      {node.file.status === "added" ? (
        <Badge variant="default" className="px-1 text-[10px]">
          A
        </Badge>
      ) : node.file.status === "changed" ? (
        <Badge variant="secondary" className="px-1 text-[10px]">
          M
        </Badge>
      ) : null}
    </Button>
  )
}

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
  const activeFile =
    files.find((f) => f.path === selectedFilePath) ?? files[0] ?? null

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
        <div className="h-64 animate-pulse rounded-lg border bg-muted/30" />
        <div className="h-96 animate-pulse rounded-lg border bg-muted/30" />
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
      <div className="rounded-lg border p-6 text-sm text-muted-foreground">
        No compiled files available for this version.
      </div>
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
        {/* Desktop File Tree */}
        <div className="hidden max-h-[620px] overflow-y-auto rounded-lg border bg-card p-2 md:block">
          {treeContent}
        </div>

        {/* Mobile File Tree Sheet */}
        <Sheet open={treeSheetOpen} onOpenChange={setTreeSheetOpen}>
          <SheetContent side="left" className="w-[280px] overflow-y-auto p-4">
            <SheetHeader className="px-0 pt-0 pb-2">
              <SheetTitle>Project Files</SheetTitle>
            </SheetHeader>
            {treeContent}
          </SheetContent>
        </Sheet>

        {/* Syntax-Highlighted Read-Only CodeBlock */}
        {activeFile ? (
          <CodeBlock className="max-h-[620px]">
            <CodeBlockHeader className="border-b pb-2.5">
              <CodeBlockTitle className="font-mono text-xs">{activeFile.path}</CodeBlockTitle>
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
            <CodeBlockContent lineNumbers className="max-h-[560px] text-xs">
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
