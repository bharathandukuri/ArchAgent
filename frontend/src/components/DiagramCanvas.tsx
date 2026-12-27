import * as React from "react"
import { Copy, Download, Maximize, ZoomIn, ZoomOut } from "lucide-react"

import { MermaidRenderer } from "@/components/mermaid-renderer"
import { downloadSvgString } from "@/components/mermaid-renderer/mermaid-utils"
import { useToast } from "@/components/ToastProvider"
import { Button } from "@/components/ui/button"

export interface DiagramCanvasProps {
  code: string
  downloadName: string
  renderError?: (error: string) => React.ReactNode
}

export function DiagramCanvas({ code, downloadName, renderError }: DiagramCanvasProps) {
  const { showToast } = useToast()
  const [zoom, setZoom] = React.useState(1)
  const [renderedSvg, setRenderedSvg] = React.useState<string | null>(null)

  const handleCopySource = async () => {
    try {
      await navigator.clipboard?.writeText(code)
      showToast("Copied Mermaid source")
    } catch {
      showToast("Copy failed", "default")
    }
  }

  const handleDownloadSvg = () => {
    if (!renderedSvg) return
    downloadSvgString(renderedSvg, downloadName)
    showToast(`Downloaded ${downloadName}.svg`)
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            aria-label="Zoom out diagram"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(2))))}
          >
            <ZoomOut className="size-3.5" />
          </Button>
          <span className="min-w-[48px] text-center font-mono text-xs">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            aria-label="Zoom in diagram"
            onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.2).toFixed(2))))}
          >
            <ZoomIn className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label="Fit diagram"
            onClick={() => setZoom(1)}
          >
            <Maximize className="size-3.5" />
            Fit
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button type="button" size="xs" variant="outline" onClick={() => void handleCopySource()}>
            <Copy className="size-3.5" />
            Copy Source
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={!renderedSvg}
            onClick={handleDownloadSvg}
          >
            <Download className="size-3.5" />
            Download SVG
          </Button>
        </div>
      </div>

      <div className="min-h-[420px] w-full overflow-auto rounded-lg border bg-background p-3">
        <div
          style={{
            width: zoom === 1 ? "100%" : `${Math.round(zoom * 100)}%`,
            minWidth: "100%",
          }}
          className="[&_[data-slot=mermaid-diagram]_svg]:h-auto [&_[data-slot=mermaid-diagram]_svg]:w-full"
        >
          <MermaidRenderer
            code={code}
            downloadName={downloadName}
            renderError={renderError}
            onRender={(svg) => setRenderedSvg(svg)}
            onCopy={() => showToast("Copied Mermaid source")}
          />
        </div>
      </div>
    </div>
  )
}
