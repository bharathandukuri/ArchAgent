import * as React from "react"
import { GitCompare, History, RotateCcw } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { SpecVersionSummary, VersionDiffResponse } from "@/types/arch"

export interface VersionTimelineDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  versions: SpecVersionSummary[]
  activeVersionNum: number
  busy: boolean
  diffResult: VersionDiffResponse | null
  onSelectVersion: (versionNum: number) => void
  onRestoreVersion: (versionNum: number) => Promise<void>
  onCompareVersions: (fromV: number, toV: number) => Promise<void>
}

export function VersionTimelineDrawer({
  open,
  onOpenChange,
  versions,
  activeVersionNum,
  busy,
  diffResult,
  onSelectVersion,
  onRestoreVersion,
  onCompareVersions,
}: VersionTimelineDrawerProps) {
  const [fromV, setFromV] = React.useState<string>("")
  const [toV, setToV] = React.useState<string>("")

  React.useEffect(() => {
    if (versions.length >= 2) {
      setFromV(String(versions[versions.length - 2].version_num))
      setToV(String(versions[versions.length - 1].version_num))
    } else if (versions.length === 1) {
      setFromV(String(versions[0].version_num))
      setToV(String(versions[0].version_num))
    }
  }, [versions])

  const idToNum = React.useMemo(() => {
    const map: Record<string, number> = {}
    for (const v of versions) {
      map[v.id] = v.version_num
    }
    return map
  }, [versions])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="size-4" />
            Version Timeline
          </DialogTitle>
          <DialogDescription>
            Compare any two versions or restore an earlier snapshot as a new version.
          </DialogDescription>
        </DialogHeader>

        {versions.length >= 2 ? (
          <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium">Compare</span>
              <Select value={fromV} onValueChange={(v) => v && setFromV(v)}>
                <SelectTrigger className="h-8 w-[100px] text-xs" aria-label="Compare from version">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {versions.map((v) => (
                    <SelectItem key={v.id} value={String(v.version_num)}>
                      v{v.version_num}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-xs text-muted-foreground">to</span>
              <Select value={toV} onValueChange={(v) => v && setToV(v)}>
                <SelectTrigger className="h-8 w-[100px] text-xs" aria-label="Compare to version">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {versions.map((v) => (
                    <SelectItem key={v.id} value={String(v.version_num)}>
                      v{v.version_num}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy || !fromV || !toV}
                onClick={() => void onCompareVersions(Number(fromV), Number(toV))}
              >
                <GitCompare className="size-3.5" />
                Compare
              </Button>
            </div>

            {diffResult ? (
              <div className="space-y-1.5 border-t pt-2 text-xs">
                <p className="font-medium">
                  Diff v{diffResult.from_version} -&gt; v{diffResult.to_version}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {diffResult.diff.added_nodes.map((n) => (
                    <Badge key={`an-${n}`} variant="default" className="font-mono text-[11px]">
                      + node:{n}
                    </Badge>
                  ))}
                  {diffResult.diff.changed_nodes.map((n) => (
                    <Badge key={`cn-${n}`} variant="secondary" className="font-mono text-[11px]">
                      ~ node:{n}
                    </Badge>
                  ))}
                  {diffResult.diff.removed_nodes.map((n) => (
                    <Badge key={`rn-${n}`} variant="destructive" className="font-mono text-[11px]">
                      - node:{n}
                    </Badge>
                  ))}
                  {diffResult.diff.added_tables.map((t) => (
                    <Badge key={`at-${t}`} variant="default" className="font-mono text-[11px]">
                      + table:{t}
                    </Badge>
                  ))}
                  {diffResult.diff.changed_tables.map((t) => (
                    <Badge key={`ct-${t}`} variant="secondary" className="font-mono text-[11px]">
                      ~ table:{t}
                    </Badge>
                  ))}
                  {diffResult.diff.removed_tables.map((t) => (
                    <Badge key={`rt-${t}`} variant="destructive" className="font-mono text-[11px]">
                      - table:{t}
                    </Badge>
                  ))}
                  {diffResult.diff.added_endpoints.map((ep) => (
                    <Badge key={`ae-${ep}`} variant="default" className="font-mono text-[11px]">
                      + {ep}
                    </Badge>
                  ))}
                  {diffResult.diff.removed_endpoints.map((ep) => (
                    <Badge key={`re-${ep}`} variant="destructive" className="font-mono text-[11px]">
                      - {ep}
                    </Badge>
                  ))}
                  {diffResult.diff.scale_changes.map((sc) => (
                    <Badge key={`sc-${sc}`} variant="outline" className="font-mono text-[11px]">
                      {sc}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-2">
          {[...versions].reverse().map((v) => {
            const parentNum = v.parent_version_id ? idToNum[v.parent_version_id] : undefined
            const isActive = v.version_num === activeVersionNum
            return (
              <div
                key={v.id}
                className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={isActive ? "default" : "secondary"}>v{v.version_num}</Badge>
                    {parentNum !== undefined ? (
                      <Badge variant="outline" className="text-[11px]">
                        from v{parentNum}
                      </Badge>
                    ) : null}
                    <span className="text-xs font-medium">{v.change_summary}</span>
                  </div>
                  {v.user_prompt ? (
                    <p className="text-xs text-muted-foreground">{v.user_prompt}</p>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {!isActive ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        onSelectVersion(v.version_num)
                        onOpenChange(false)
                      }}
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
                    <RotateCcw className="size-3" />
                    Restore
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}
