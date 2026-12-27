import { Cpu, Database, Layers, Moon, Plus, Sun } from "lucide-react"
import { Link } from "react-router-dom"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { HealthStatus } from "@/types/arch"

export interface AppHeaderProps {
  health: HealthStatus | null
  dark: boolean
  onToggleTheme: () => void
}

export function AppHeader({ health, dark, onToggleTheme }: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link to="/" className="flex items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-ring rounded-md">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Layers className="size-4" />
          </div>
          <div>
            <span className="block text-sm font-semibold tracking-tight">ArchAgent Studio</span>
            <span className="block text-xs text-muted-foreground">
              Local LLM Software Architecture Generator
            </span>
          </div>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {health ? (
            <>
              <Badge variant={health.db === "ok" ? "secondary" : "destructive"} className="gap-1">
                <Database className="size-3" />
                Postgres: {health.db}
              </Badge>
              <Badge variant={health.ollama === "ok" ? "secondary" : "outline"} className="gap-1">
                <Cpu className="size-3" />
                {health.ollama_model} ({health.ollama})
              </Badge>
            </>
          ) : null}

          <Link to="/new">
            <Button type="button" size="sm" variant="default">
              <Plus className="size-3.5" />
              New Project
            </Button>
          </Link>

          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Toggle theme"
            onClick={onToggleTheme}
          >
            {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
        </div>
      </div>
    </header>
  )
}
