import { createBrowserRouter, Outlet, RouterProvider, type RouteObject } from "react-router-dom"

import { AppHeader } from "@/components/AppHeader"
import { ToastProvider } from "@/components/ToastProvider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useHealth } from "@/hooks/useHealth"
import { useTheme } from "@/hooks/useTheme"
import { NewProjectPage } from "@/pages/NewProjectPage"
import { ProjectOptionPage } from "@/pages/ProjectOptionPage"
import { ProjectOverviewPage } from "@/pages/ProjectOverviewPage"
import { ProjectsPage } from "@/pages/ProjectsPage"

function AppLayout() {
  const { isDark, toggleTheme } = useTheme()
  const { health } = useHealth()

  return (
    <TooltipProvider>
      <ToastProvider>
        <div className="min-h-screen overflow-x-hidden bg-background text-foreground">
          <AppHeader health={health} dark={isDark} onToggleTheme={toggleTheme} />
          <main className="mx-auto max-w-[1440px] p-4 sm:p-6">
            <Outlet />
          </main>
        </div>
      </ToastProvider>
    </TooltipProvider>
  )
}

export const routeConfig: RouteObject[] = [
  {
    path: "/",
    element: <AppLayout />,
    children: [
      { index: true, element: <ProjectsPage /> },
      { path: "new", element: <NewProjectPage /> },
      { path: "projects/:id", element: <ProjectOverviewPage /> },
      { path: "projects/:id/:option", element: <ProjectOptionPage /> },
    ],
  },
]

const browserRouter = createBrowserRouter(routeConfig)

export function App() {
  return <RouterProvider router={browserRouter} />
}

export default App
