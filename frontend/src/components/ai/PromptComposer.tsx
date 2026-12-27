import * as React from "react"
import { ArrowUpIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"

export interface PromptComposerProps {
  value: string
  onChange: (next: string) => void
  onSubmit: (text: string) => void | Promise<void>
  placeholder?: string
  ariaLabel?: string
  submitLabel?: string
  disabled?: boolean
  suggestions?: string[]
  onSelectSuggestion?: (suggestion: string) => void
  footerLeft?: React.ReactNode
  minRows?: number
}

export function PromptComposer({
  value,
  onChange,
  onSubmit,
  placeholder = "Describe the software system or change request...",
  ariaLabel = "Prompt input",
  submitLabel = "Send",
  disabled = false,
  suggestions = [],
  onSelectSuggestion,
  footerLeft,
  minRows = 3,
}: PromptComposerProps) {
  const canSend = value.trim().length > 0 && !disabled

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && canSend) {
      e.preventDefault()
      void onSubmit(value.trim())
    }
  }

  return (
    <div className="space-y-2.5">
      {suggestions.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" aria-label="Suggestions">
          {suggestions.map((item) => (
            <Button
              key={item}
              type="button"
              size="xs"
              variant="outline"
              disabled={disabled}
              className="rounded-full text-xs font-normal"
              onClick={() => {
                if (onSelectSuggestion) {
                  onSelectSuggestion(item)
                } else {
                  onChange(item)
                }
              }}
            >
              {item}
            </Button>
          ))}
        </div>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (canSend) void onSubmit(value.trim())
        }}
      >
        <InputGroup className="flex-col items-stretch">
          <InputGroupTextarea
            rows={minRows}
            aria-label={ariaLabel}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="min-h-[72px] text-sm"
          />
          <InputGroupAddon align="block-end" className="justify-between">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              {footerLeft}
            </div>
            <InputGroupButton
              type="submit"
              size="sm"
              variant="default"
              disabled={!canSend}
              aria-label={submitLabel}
            >
              <ArrowUpIcon className="size-3.5" />
              <span>{submitLabel}</span>
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </form>
    </div>
  )
}
