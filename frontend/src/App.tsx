import {
  createBrowserRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useParams,
  useSearchParams,
  type RouteObject,
} from "react-router-dom"

import { AppHeader } from "@/components/AppHeader"
import { ToastProvider } from "@/components/ToastProvider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useHealth } from "@/hooks/useHealth"
import { useTheme } from "@/hooks/useTheme"
import { NewProjectPage } from "@/pages/NewProjectPage"
import { ProjectsPage } from "@/pages/ProjectsPage"
import { ProjectWorkspacePage } from "@/pages/ProjectWorkspacePage"

const LEGACY_OPTION_TO_TAB: Record<string, string> = {
  hld: "hld",
  sequence: "flows",
  database: "data",
  "api-spec": "api",
  assumptions: "assumptions",
  "design-doc": "doc",
  refine: "hld",
  versions: "hld",
}

function LegacyOptionRedirect() {
  const { id, option } = useParams<{ id: string; option: string }>()
  const [searchParams] = useSearchParams()
  const v = searchParams.get("v")
  const tab = (option && LEGACY_OPTION_TO_TAB[option]) || "hld"
  const qs = new URLSearchParams({ tab })
  if (v) qs.set("v", v)
  return <Navigate to={`/projects/${id}?${qs.toString()}`} replace />
}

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
      { path: "projects/:id", element: <ProjectWorkspacePage /> },
      { path: "projects/:id/:option", element: <LegacyOptionRedirect /> },
    ],
  },
]

const browserRouter = createBrowserRouter(routeConfig)

export function App() {
  return <RouterProvider router={browserRouter} />
}

export default App
