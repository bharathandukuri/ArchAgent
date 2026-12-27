import * as React from "react"
import { toast } from "sonner"

import { Toaster } from "@/components/ui/sonner"

interface ToastContextValue {
  showToast: (message: string, variant?: "default" | "success" | "error") => void
}

const ToastContext = React.createContext<ToastContextValue>({
  showToast: (message, variant = "success") => {
    if (variant === "error") toast.error(message)
    else if (variant === "default") toast(message)
    else toast.success(message)
  },
})

export function ToastProvider({
  children,
  theme = "system",
}: {
  children: React.ReactNode
  theme?: "light" | "dark" | "system"
}) {
  const showToast = React.useCallback(
    (message: string, variant: "default" | "success" | "error" = "success") => {
      if (variant === "error") toast.error(message)
      else if (variant === "default") toast(message)
      else toast.success(message)
    },
    []
  )

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <Toaster theme={theme} position="bottom-right" />
    </ToastContext.Provider>
  )
}

export function useToast() {
  return React.useContext(ToastContext)
}
