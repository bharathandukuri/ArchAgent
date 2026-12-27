import {
  HistoryIcon,
  MoreHorizontalIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { SpecVersionSummary } from "@/types/arch"

export function WorkspaceHeaderActions({
  versionNum,
  versions,
  assistantOpen,
  onVersionChange,
  onOpenHistory,
  onToggleAssistant,
  onOpenRename,
  onOpenDelete,
}: {
  versionNum: number
  versions: SpecVersionSummary[]
  assistantOpen: boolean
  onVersionChange: (nextV: string | null) => void
  onOpenHistory: () => void
  onToggleAssistant: () => void
  onOpenRename: () => void
  onOpenDelete: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {versionNum > 0 ? (
        <Badge variant="secondary" className="hidden font-mono sm:inline-flex">
          v{versionNum}
        </Badge>
      ) : null}

      {versions.length > 0 ? (
        <Select value={String(versionNum)} onValueChange={onVersionChange}>
          <SelectTrigger aria-label="Select version" className="h-8 w-[140px] text-xs sm:w-[175px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {versions.map((v) => (
              <SelectItem key={v.id} value={String(v.version_num)}>
                v{v.version_num} — {v.change_summary.slice(0, 22)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      <Button
        type="button"
        size="xs"
        variant="outline"
        disabled={versions.length === 0}
        onClick={onOpenHistory}
      >
        <HistoryIcon className="size-3.5" />
        <span className="hidden sm:inline">History</span>
      </Button>

      <Button
        type="button"
        size="xs"
        variant="outline"
        aria-label={assistantOpen ? "Collapse assistant panel" : "Expand assistant panel"}
        onClick={onToggleAssistant}
        className="hidden lg:inline-flex"
      >
        {assistantOpen ? (
          <PanelRightCloseIcon className="size-3.5" />
        ) : (
          <PanelRightOpenIcon className="size-3.5" />
        )}
        <span>Assistant</span>
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              size="icon-xs"
              variant="outline"
              aria-label="Project options"
            />
          }
        >
          <MoreHorizontalIcon className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={onOpenRename}>
            <PencilIcon />
            Rename Project
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={onOpenDelete}>
            <Trash2Icon />
            Delete Project
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
