import {
  createBrowserRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useParams,
  useSearchParams,
  type RouteObject,
} from "react-router-dom"

import { AppSidebar } from "@/components/shell/AppSidebar"
import { AppTopBar } from "@/components/shell/AppTopBar"
import { CommandPalette } from "@/components/shell/CommandPalette"
import { ShellProvider } from "@/components/shell/ShellContext"
import { ToastProvider } from "@/components/ToastProvider"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useHealth } from "@/hooks/useHealth"
import { useTheme } from "@/hooks/useTheme"
import { NewProjectPage } from "@/pages/NewProjectPage"
import { ProjectsPage } from "@/pages/ProjectsPage"
import { ProjectWorkspacePage } from "@/pages/ProjectWorkspacePage"

const LEGACY_OPTION_TO_TAB: Record<string, string> = {
  overview: "overview",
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
  const { isDark, preference, setPreference, toggleTheme } = useTheme()
  const { health } = useHealth()

  return (
    <TooltipProvider>
      <ToastProvider theme={isDark ? "dark" : "light"}>
        <ShellProvider value={{ health, isDark, preference, setPreference, toggleTheme }}>
          <SidebarProvider defaultOpen>
            <AppSidebar />
            <SidebarInset className="min-w-0 overflow-x-hidden">
              <AppTopBar />
              <div className="mx-auto w-full max-w-[1440px] flex-1 p-3 sm:p-5 lg:p-6">
                <Outlet />
              </div>
            </SidebarInset>
            <CommandPalette />
          </SidebarProvider>
        </ShellProvider>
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
