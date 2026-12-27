import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Message, MessageContent } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"

export interface ChatTurn {
  id: string
  role: "user" | "assistant"
  text: string
  checkpointVersion?: number
}

export function ChatMessageList({ history }: { history: ChatTurn[] }) {
  if (history.length === 0) return null

  return (
    <MessageScrollerProvider>
      <MessageScroller className="max-h-60 rounded-md border bg-muted/10 p-2">
        <MessageScrollerViewport>
          <MessageScrollerContent className="space-y-2">
            {history.map((turn) => (
              <MessageScrollerItem key={turn.id}>
                <Message align={turn.role === "user" ? "end" : "start"}>
                  <MessageContent className="space-y-1 text-xs">
                    <Bubble
                      align={turn.role === "user" ? "end" : "start"}
                      variant={turn.role === "user" ? "muted" : "outline"}
                      className="text-xs"
                    >
                      <BubbleContent>{turn.text}</BubbleContent>
                    </Bubble>
                    {turn.checkpointVersion ? (
                      <span className="text-[11px] text-muted-foreground">
                        Saved checkpoint v{turn.checkpointVersion}
                      </span>
                    ) : null}
                  </MessageContent>
                </Message>
              </MessageScrollerItem>
            ))}
          </MessageScrollerContent>
        </MessageScrollerViewport>
      </MessageScroller>
    </MessageScrollerProvider>
  )
}
