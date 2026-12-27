import * as React from "react"
import { BrowserRouter, Route, Routes } from "react-router-dom"

import { AppHeader } from "@/components/AppHeader"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useHealth } from "@/hooks/useHealth"
import { NewProjectPage } from "@/pages/NewProjectPage"
import { ProjectOptionPage } from "@/pages/ProjectOptionPage"
import { ProjectOverviewPage } from "@/pages/ProjectOverviewPage"
import { ProjectsPage } from "@/pages/ProjectsPage"

export function AppRoutes() {
  const [dark, setDark] = React.useState(false)
  const { health } = useHealth()

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", dark)
  }, [dark])

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-background text-foreground">
        <AppHeader health={health} dark={dark} onToggleTheme={() => setDark((d) => !d)} />
        <main className="mx-auto max-w-[1440px] p-4 sm:p-6">
          <Routes>
            <Route path="/" element={<ProjectsPage />} />
            <Route path="/new" element={<NewProjectPage />} />
            <Route path="/projects/:id" element={<ProjectOverviewPage />} />
            <Route path="/projects/:id/:option" element={<ProjectOptionPage />} />
          </Routes>
        </main>
      </div>
    </TooltipProvider>
  )
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}

export default App
