import * as React from "react"
import { SearchIcon } from "lucide-react"
import { Link } from "react-router-dom"

import { useShell } from "@/components/shell/ShellContext"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"

export function AppTopBar() {
  const { breadcrumbs, headerActions, setCommandOpen } = useShell()

  return (
    <header className="sticky top-0 z-20 flex h-13 shrink-0 items-center justify-between gap-2 border-b bg-background/95 px-3 backdrop-blur sm:px-4">
      <div className="flex min-w-0 items-center gap-2">
        <SidebarTrigger aria-label="Toggle navigation sidebar" />
        <Separator orientation="vertical" className="h-4" />
        <Breadcrumb className="min-w-0">
          <BreadcrumbList className="flex-nowrap truncate">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1
              return (
                <React.Fragment key={`${crumb.label}-${idx}`}>
                  <BreadcrumbItem className="min-w-0">
                    {isLast || !crumb.to ? (
                      <BreadcrumbPage className="truncate font-medium">
                        {crumb.label}
                      </BreadcrumbPage>
                    ) : (
                      <BreadcrumbLink render={<Link to={crumb.to} />} className="truncate">
                        {crumb.label}
                      </BreadcrumbLink>
                    )}
                  </BreadcrumbItem>
                  {!isLast ? <BreadcrumbSeparator /> : null}
                </React.Fragment>
              )
            })}
          </BreadcrumbList>
        </Breadcrumb>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {headerActions}
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Open command palette"
          onClick={() => setCommandOpen(true)}
          className="hidden gap-2 text-xs text-muted-foreground sm:inline-flex"
        >
          <SearchIcon className="size-3.5" />
          <span>Search…</span>
          <Kbd className="text-[10px]">⌘K</Kbd>
        </Button>
      </div>
    </header>
  )
}
