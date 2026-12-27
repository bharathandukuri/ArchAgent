import { BookmarkCheckIcon, RotateCcwIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker"
import type { SpecVersionSummary } from "@/types/arch"

export interface CheckpointHistoryProps {
  versions: SpecVersionSummary[]
  activeVersionNum: number
  busy?: boolean
  onSelectVersion: (versionNum: number) => void
  onRestoreVersion: (versionNum: number) => Promise<void> | void
}

export function CheckpointHistory({
  versions,
  activeVersionNum,
  busy = false,
  onSelectVersion,
  onRestoreVersion,
}: CheckpointHistoryProps) {
  const idToNum: Record<string, number> = {}
  for (const v of versions) idToNum[v.id] = v.version_num

  return (
    <div className="space-y-2.5">
      {[...versions].reverse().map((v) => {
        const parentNum = v.parent_version_id ? idToNum[v.parent_version_id] : undefined
        const isActive = v.version_num === activeVersionNum

        return (
          <div key={v.id} className="space-y-1.5 rounded-lg border bg-card p-3">
            <Marker variant="border">
              <MarkerIcon>
                <BookmarkCheckIcon className="size-3.5 text-primary" />
              </MarkerIcon>
              <MarkerContent className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-1.5 text-xs">
                  <Badge variant={isActive ? "default" : "secondary"}>v{v.version_num}</Badge>
                  {parentNum !== undefined ? (
                    <Badge variant="outline" className="text-[10px]">
                      from v{parentNum}
                    </Badge>
                  ) : null}
                  <span className="font-medium text-foreground">{v.change_summary}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  {!isActive ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => onSelectVersion(v.version_num)}
                    >
                      View
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void onRestoreVersion(v.version_num)}
                  >
                    <RotateCcwIcon className="size-3" />
                    Restore
                  </Button>
                </span>
              </MarkerContent>
            </Marker>
            {v.user_prompt ? (
              <p className="text-xs text-muted-foreground">{v.user_prompt}</p>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
