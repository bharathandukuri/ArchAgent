import * as React from "react"
import { CheckCircle2, Info, X } from "lucide-react"

export interface ToastItem {
  id: string
  message: string
  variant?: "default" | "success"
}

interface ToastContextValue {
  showToast: (message: string, variant?: "default" | "success") => void
}

const ToastContext = React.createContext<ToastContextValue>({
  showToast: () => {},
})

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([])

  const dismiss = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const showToast = React.useCallback(
    (message: string, variant: "default" | "success" = "success") => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setToasts((prev) => [...prev.slice(-3), { id, message, variant }])
      window.setTimeout(() => dismiss(id), 2800)
    },
    [dismiss]
  )

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex items-center justify-between gap-2.5 rounded-lg border bg-popover px-3.5 py-2.5 text-xs font-medium text-popover-foreground shadow-lg"
          >
            <span className="flex items-center gap-2">
              {t.variant === "success" ? (
                <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
              ) : (
                <Info className="size-4 shrink-0 text-primary" />
              )}
              <span>{t.message}</span>
            </span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismiss(t.id)}
              className="rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  return React.useContext(ToastContext)
}
