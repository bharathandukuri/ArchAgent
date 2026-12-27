import * as React from "react"
import { CopyIcon, DownloadIcon } from "lucide-react"

import { HighlightedCodeBlock } from "@/components/code-block"
import { DiagramCanvas } from "@/components/DiagramCanvas"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { ProposalOut, TableSpec } from "@/types/arch"

export function DataTab({
  erdCode,
  tables,
  sqlDdl,
  proposal,
  renderError,
  onSelectTable,
  onCopySql,
  onDownloadSql,
}: {
  erdCode: string
  tables: TableSpec[]
  sqlDdl: string
  proposal: ProposalOut | null
  renderError: (error: string) => React.ReactNode
  onSelectTable: (table: TableSpec) => void
  onCopySql: () => void
  onDownloadSql: () => void
}) {
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="border-b pb-3">
          <CardTitle className="text-base">Entity-Relationship Diagram (ERD)</CardTitle>
        </CardHeader>
        <CardContent className="p-4">
          <DiagramCanvas code={erdCode} downloadName="erd-diagram" renderError={renderError} />
        </CardContent>
      </Card>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Tables</h3>
          <span className="text-xs text-muted-foreground">
            Click any table to edit columns, remove, or ask AI
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {tables.map((table) => {
            const isAdded = proposal?.diff.added_tables.includes(table.name)
            const isChanged = proposal?.diff.changed_tables.includes(table.name)
            return (
              <button
                key={table.name}
                type="button"
                onClick={() => onSelectTable(table)}
                className="flex flex-col gap-1 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/60 hover:bg-muted/30"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold">{table.name}</span>
                  <div className="flex items-center gap-1">
                    {isAdded ? <Badge variant="default">+ Added</Badge> : null}
                    {isChanged ? <Badge variant="secondary">~ Changed</Badge> : null}
                    <Badge variant="outline" className="text-[10px]">
                      {table.columns.length} cols
                    </Badge>
                  </div>
                </div>
                {table.description ? (
                  <span className="text-xs text-muted-foreground">{table.description}</span>
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
          <CardTitle className="text-base">PostgreSQL DDL</CardTitle>
          <div className="flex gap-2">
            <Button type="button" size="xs" variant="outline" onClick={onCopySql}>
              <CopyIcon className="size-3" />
              Copy SQL
            </Button>
            <Button type="button" size="xs" variant="outline" onClick={onDownloadSql}>
              <DownloadIcon className="size-3" />
              Download .sql
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-4">
          <HighlightedCodeBlock
            code={sqlDdl}
            language="sql"
            filename="schema.sql"
            lineNumbers
            showCopy={false}
            contentClassName="max-h-[520px] text-xs"
          />
        </CardContent>
      </Card>
    </div>
  )
}
