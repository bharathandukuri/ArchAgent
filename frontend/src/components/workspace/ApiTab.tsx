import { CopyIcon, DownloadIcon } from "lucide-react"

import { HighlightedCodeBlock } from "@/components/code-block"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { EndpointSpec, ProposalOut } from "@/types/arch"

export function ApiTab({
  endpoints,
  openapiYaml,
  proposal,
  onSelectEndpoint,
  onCopyYaml,
  onDownloadYaml,
}: {
  endpoints: EndpointSpec[]
  openapiYaml: string
  proposal: ProposalOut | null
  onSelectEndpoint: (endpoint: EndpointSpec) => void
  onCopyYaml: () => void
  onDownloadYaml: () => void
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Endpoints</h3>
          <span className="text-xs text-muted-foreground">
            Click any endpoint to edit, remove, or ask AI
          </span>
        </div>

        <div className="space-y-2">
          {endpoints.map((ep) => {
            const key = `${ep.method} ${ep.path}`
            const isAdded = proposal?.diff.added_endpoints.includes(key)
            const isChanged = proposal?.diff.changed_endpoints.includes(key)
            return (
              <button
                key={key}
                type="button"
                onClick={() => onSelectEndpoint(ep)}
                className="flex w-full flex-col gap-1 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/60 hover:bg-muted/30"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold">
                    {ep.method} {ep.path}
                  </span>
                  <div className="flex items-center gap-1">
                    {isAdded ? <Badge variant="default">+ Added</Badge> : null}
                    {isChanged ? <Badge variant="secondary">~ Changed</Badge> : null}
                    <Badge variant="outline" className="text-[10px]">
                      {ep.auth ?? "none"}
                    </Badge>
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">{ep.summary}</span>
              </button>
            )
          })}
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
          <CardTitle className="text-base">OpenAPI 3.1 Specification</CardTitle>
          <div className="flex gap-2">
            <Button type="button" size="xs" variant="outline" onClick={onCopyYaml}>
              <CopyIcon className="size-3" />
              Copy YAML
            </Button>
            <Button type="button" size="xs" variant="outline" onClick={onDownloadYaml}>
              <DownloadIcon className="size-3" />
              Download YAML
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-4">
          <HighlightedCodeBlock
            code={openapiYaml}
            language="yaml"
            filename="openapi.yaml"
            lineNumbers
            showCopy={false}
            contentClassName="max-h-[520px] text-xs"
          />
        </CardContent>
      </Card>
    </div>
  )
}
