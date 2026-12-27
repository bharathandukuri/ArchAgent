import * as React from "react"

import type { HealthStatus, ProjectSummary } from "@/types/arch"

export interface BreadcrumbSegment {
  label: string
  to?: string
}

interface ShellContextValue {
  breadcrumbs: BreadcrumbSegment[]
  setBreadcrumbs: (items: BreadcrumbSegment[]) => void
  headerActions: React.ReactNode
  setHeaderActions: (node: React.ReactNode) => void
  recentProjects: ProjectSummary[]
  setRecentProjects: React.Dispatch<React.SetStateAction<ProjectSummary[]>>
  commandOpen: boolean
  setCommandOpen: React.Dispatch<React.SetStateAction<boolean>>
  health: HealthStatus | null
  isDark: boolean
  preference: "system" | "light" | "dark"
  setPreference: (pref: "system" | "light" | "dark") => void
  toggleTheme: () => void
}

const ShellContext = React.createContext<ShellContextValue | null>(null)

export function ShellProvider({
  value,
  children,
}: {
  value: Omit<
    ShellContextValue,
    | "breadcrumbs"
    | "setBreadcrumbs"
    | "headerActions"
    | "setHeaderActions"
    | "recentProjects"
    | "setRecentProjects"
    | "commandOpen"
    | "setCommandOpen"
  >
  children: React.ReactNode
}) {
  const [breadcrumbs, setBreadcrumbs] = React.useState<BreadcrumbSegment[]>([
    { label: "Projects" },
  ])
  const [headerActions, setHeaderActions] = React.useState<React.ReactNode>(null)
  const [recentProjects, setRecentProjects] = React.useState<ProjectSummary[]>([])
  const [commandOpen, setCommandOpen] = React.useState(false)

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setCommandOpen((open) => !open)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  const ctx = React.useMemo<ShellContextValue>(
    () => ({
      ...value,
      breadcrumbs,
      setBreadcrumbs,
      headerActions,
      setHeaderActions,
      recentProjects,
      setRecentProjects,
      commandOpen,
      setCommandOpen,
    }),
    [value, breadcrumbs, headerActions, recentProjects, commandOpen]
  )

  return <ShellContext.Provider value={ctx}>{children}</ShellContext.Provider>
}

export function useShell() {
  const ctx = React.useContext(ShellContext)
  if (!ctx) {
    throw new Error("useShell must be used inside ShellProvider")
  }
  return ctx
}
