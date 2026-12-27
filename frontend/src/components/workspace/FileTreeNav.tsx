import { ChevronRightIcon, FileIcon, FolderIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import type { ProjectFileItem } from "@/types/arch"

export type TreeNode =
  | { type: "file"; name: string; path: string; file: ProjectFileItem }
  | { type: "folder"; name: string; path: string; children: TreeNode[] }

export function buildFileTree(files: ProjectFileItem[]): TreeNode[] {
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

  const toNodes = (folder: MutableFolder): TreeNode[] => [
    ...Object.values(folder.folders).map(
      (sub): TreeNode => ({
        type: "folder",
        name: sub.name,
        path: sub.path,
        children: toNodes(sub),
      })
    ),
    ...folder.files.map(
      (f): TreeNode => ({
        type: "file",
        name: f.name,
        path: f.path,
        file: f,
      })
    ),
  ]

  return toNodes(root)
}

export function FileTreeNode({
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

  return (
    <Button
      type="button"
      variant={node.path === selectedPath ? "secondary" : "ghost"}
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
