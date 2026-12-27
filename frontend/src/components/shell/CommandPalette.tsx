import {
  FolderKanbanIcon,
  LayersIcon,
  MoonIcon,
  PlusIcon,
  SunIcon,
} from "lucide-react"
import { useLocation, useNavigate } from "react-router-dom"

import { useShell } from "@/components/shell/ShellContext"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command"

const WORKSPACE_SECTIONS = [
  { key: "overview", label: "Overview" },
  { key: "hld", label: "Architecture" },
  { key: "flows", label: "Flows" },
  { key: "data", label: "Data" },
  { key: "api", label: "API" },
  { key: "assumptions", label: "Assumptions" },
  { key: "files", label: "Files" },
  { key: "doc", label: "Doc" },
]

export function CommandPalette() {
  const navigate = useNavigate()
  const location = useLocation()
  const { commandOpen, setCommandOpen, recentProjects, isDark, toggleTheme } = useShell()

  const workspaceMatch = location.pathname.match(/^\/projects\/([^/]+)/)
  const activeProjectId = workspaceMatch?.[1]

  const runAction = (fn: () => void) => {
    setCommandOpen(false)
    fn()
  }

  return (
    <CommandDialog
      open={commandOpen}
      onOpenChange={setCommandOpen}
      title="Command Palette"
      description="Jump to a project, workspace tab, or action."
    >
      <Command>
        <CommandInput placeholder="Type a command or search projects..." />
        <CommandList>
          <CommandEmpty>No matching commands or projects.</CommandEmpty>

          <CommandGroup heading="Navigation">
            <CommandItem onSelect={() => runAction(() => navigate("/"))}>
              <FolderKanbanIcon />
              <span>All Projects</span>
            </CommandItem>
            <CommandItem onSelect={() => runAction(() => navigate("/new"))}>
              <PlusIcon />
              <span>New Architecture</span>
            </CommandItem>
            <CommandItem onSelect={() => runAction(toggleTheme)}>
              {isDark ? <SunIcon /> : <MoonIcon />}
              <span>{isDark ? "Switch to Light Theme" : "Switch to Dark Theme"}</span>
              <CommandShortcut>Theme</CommandShortcut>
            </CommandItem>
          </CommandGroup>

          {activeProjectId ? (
            <>
              <CommandSeparator />
              <CommandGroup heading="Workspace Tabs">
                {WORKSPACE_SECTIONS.map((tab) => (
                  <CommandItem
                    key={tab.key}
                    onSelect={() =>
                      runAction(() => navigate(`/projects/${activeProjectId}?tab=${tab.key}`))
                    }
                  >
                    <LayersIcon />
                    <span>Go to {tab.label}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          ) : null}

          {recentProjects.length > 0 ? (
            <>
              <CommandSeparator />
              <CommandGroup heading="Projects">
                {recentProjects.map((proj) => (
                  <CommandItem
                    key={proj.id}
                    value={`${proj.title} ${proj.prompt_excerpt}`}
                    onSelect={() => runAction(() => navigate(`/projects/${proj.id}`))}
                  >
                    <FolderKanbanIcon />
                    <span className="truncate">{proj.title}</span>
                    {proj.latest_version_num > 0 ? (
                      <CommandShortcut>v{proj.latest_version_num}</CommandShortcut>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          ) : null}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
