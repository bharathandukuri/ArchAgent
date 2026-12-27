import * as React from "react"
import { MessageSquareIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import {
  WorkspaceChatBody,
  type WorkspaceChatBodyProps,
} from "@/components/workspace/WorkspaceChatBody"
import { useRunStreamSnapshot } from "@/hooks/useRunStreamStore"

export type { ChatTurn } from "@/components/workspace/WorkspaceChatBody"

export function WorkspaceMobileSheet(props: WorkspaceChatBodyProps) {
  const [mobileOpen, setMobileOpen] = React.useState(false)
  const snap = useRunStreamSnapshot(props.streamStore)
  const effectiveBusy = props.busy || snap.isRunning
  const progress = snap.stages.length > 0 ? snap.progress : (props.progress ?? snap.progress)

  return (
    <div className="lg:hidden">
      <div className="fixed right-4 bottom-4 z-30">
        <Button type="button" size="sm" className="shadow-lg" onClick={() => setMobileOpen(true)}>
          <MessageSquareIcon className="size-4" />
          {effectiveBusy ? `Live (${progress ?? 0}%)` : "Chat & Trace"}
        </Button>
      </div>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto p-4">
          <SheetHeader className="px-0 pt-0 pb-2">
            <SheetTitle>Chat &amp; Agent Trace</SheetTitle>
          </SheetHeader>
          <WorkspaceChatBody {...props} />
        </SheetContent>
      </Sheet>
    </div>
  )
}
