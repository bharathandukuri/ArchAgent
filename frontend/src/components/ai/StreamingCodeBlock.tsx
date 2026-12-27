import * as React from "react"

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/code-block"
import { useHighlightedCode } from "@/hooks/use-highlighted-code"

export function StreamingCodeBlock({
  value,
  isStreaming,
  title = "Raw JSON Output",
  language = "json",
  maxHeightClass = "max-h-56",
  size = "sm",
}: {
  value: string
  isStreaming: boolean
  title?: string
  language?: string
  maxHeightClass?: string
  size?: "default" | "sm"
}) {
  const preRef = React.useRef<HTMLPreElement | null>(null)
  const pinnedRef = React.useRef(true)
  const lines = useHighlightedCode(value, language)

  React.useEffect(() => {
    if (!isStreaming || !pinnedRef.current || !preRef.current) return
    preRef.current.scrollTop = preRef.current.scrollHeight
  }, [value, isStreaming])

  return (
    <CodeBlock size={size} className="bg-muted/25 dark:bg-muted/15">
      <CodeBlockHeader className="border-b border-border/60 bg-muted/40 px-3 py-1.5 pt-1.5">
        <CodeBlockTitle className="font-mono text-xs text-muted-foreground">{title}</CodeBlockTitle>
        <CodeBlockActions className="static opacity-100">
          <CodeBlockCopyButton value={value} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent
        ref={preRef}
        wrap
        onScroll={(e) => {
          const el = e.currentTarget
          pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
        className={`${maxHeightClass} text-[12px] leading-relaxed`}
      >
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}
