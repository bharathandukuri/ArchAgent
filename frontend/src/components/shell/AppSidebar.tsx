import * as React from "react"
import {
  CpuIcon,
  DatabaseIcon,
  FolderKanbanIcon,
  LayersIcon,
  MoonIcon,
  PlusIcon,
  SearchIcon,
  SunIcon,
} from "lucide-react"
import { Link, useLocation } from "react-router-dom"

import { useShell } from "@/components/shell/ShellContext"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from "@/components/ui/sidebar"
import { listProjects } from "@/lib/api"

function statusDotClass(status?: string): string {
  if (status === "generating" || status === "queued") return "bg-primary animate-pulse"
  if (status === "failed" || status === "interrupted") return "bg-destructive"
  return "bg-emerald-500/80"
}

export function AppSidebar() {
  const location = useLocation()
  const { health, isDark, toggleTheme, recentProjects, setRecentProjects, setCommandOpen } =
    useShell()

  React.useEffect(() => {
    let active = true
    if (recentProjects.length === 0) {
      listProjects()
        .then((items) => {
          if (active) setRecentProjects(items)
        })
        .catch(() => {
          // Sidebar recent list is optional if caller/test omits listing
        })
    }
    return () => {
      active = false
    }
  }, [recentProjects.length, setRecentProjects])

  const navRecent = recentProjects.slice(0, 8)

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="p-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              render={<Link to="/" />}
              tooltip="ArchAgent Studio"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <LayersIcon className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-semibold tracking-tight">ArchAgent Studio</span>
                <span className="truncate text-xs text-muted-foreground">Architecture AI</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={location.pathname === "/"}
                  render={<Link to="/" />}
                  tooltip="Projects"
                >
                  <FolderKanbanIcon />
                  <span>Projects</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={location.pathname === "/new"}
                  render={<Link to="/new" />}
                  tooltip="New Architecture"
                >
                  <PlusIcon />
                  <span>New Architecture</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={() => setCommandOpen(true)}
                  tooltip="Command Palette (Ctrl/Cmd+K)"
                >
                  <SearchIcon />
                  <span>Quick Jump</span>
                  <Kbd className="ml-auto text-[10px]">⌘K</Kbd>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {navRecent.length > 0 ? (
          <>
            <SidebarSeparator />
            <SidebarGroup>
              <SidebarGroupLabel>Recent Projects</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {navRecent.map((proj) => {
                    const active = location.pathname.startsWith(`/projects/${proj.id}`)
                    return (
                      <SidebarMenuItem key={proj.id}>
                        <SidebarMenuButton
                          isActive={active}
                          render={<Link to={`/projects/${proj.id}`} />}
                          tooltip={proj.title}
                        >
                          <span
                            className={`size-2 shrink-0 rounded-full ${statusDotClass(proj.status)}`}
                          />
                          <span className="truncate">{proj.title}</span>
                          {proj.latest_version_num > 0 ? (
                            <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">
                              v{proj.latest_version_num}
                            </span>
                          ) : null}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    )
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        ) : null}
      </SidebarContent>

      <SidebarFooter className="border-t p-2.5">
        <div className="flex items-center justify-between gap-2 group-data-[collapsible=icon]:flex-col">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-[11px] text-muted-foreground group-data-[collapsible=icon]:hidden">
            <span className="inline-flex items-center gap-1" title="Postgres health">
              <DatabaseIcon className="size-3 shrink-0" />
              <span className={health?.db === "ok" ? "text-emerald-600 dark:text-emerald-400" : ""}>
                {health?.db ?? "…"}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 truncate" title="Ollama model">
              <CpuIcon className="size-3 shrink-0" />
              <span className="truncate">{health?.ollama_model ?? "ollama"}</span>
            </span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
            onClick={toggleTheme}
            className="shrink-0"
          >
            {isDark ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  )
}
