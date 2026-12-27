import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { FilesView } from "@/components/workspace/FilesView"
import type { ProjectFilesResponse } from "@/types/arch"

const SAMPLE_FILES: ProjectFilesResponse = {
  project_slug: "food-delivery-app",
  version_num: 2,
  compared_to_version_num: 1,
  removed_files: ["food-delivery-app/diagrams/sequences/legacy-flow.mmd"],
  files: [
    {
      path: "food-delivery-app/docs/design.md",
      name: "design.md",
      language: "markdown",
      status: "changed",
      content: "# Food Delivery\n\nArchitecture design document.",
    },
    {
      path: "food-delivery-app/diagrams/hld.mmd",
      name: "hld.mmd",
      language: "mermaid",
      status: "added",
      content: "flowchart TD\n  api --> redis",
    },
    {
      path: "food-delivery-app/database/schema.sql",
      name: "schema.sql",
      language: "sql",
      status: "unchanged",
      content: 'CREATE TABLE IF NOT EXISTS "orders" ("id" uuid PRIMARY KEY);',
    },
  ],
}

describe("FilesView", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("renders tree structure, diff badges, removed files, copy/zip actions, and selects files", async () => {
    const user = userEvent.setup()
    const onSelectFile = vi.fn()
    const onRetry = vi.fn()

    render(
      <FilesView
        projectId="proj-123"
        filesData={SAMPLE_FILES}
        loading={false}
        error={null}
        selectedFilePath="food-delivery-app/docs/design.md"
        onSelectFile={onSelectFile}
        onRetry={onRetry}
      />
    )

    expect(screen.getByText(/Read-only compiled bundle for v2 \(diff vs v1\)/i)).toBeInTheDocument()
    expect(screen.getByText("A")).toBeInTheDocument()
    expect(screen.getByText("M")).toBeInTheDocument()
    expect(screen.getByText(/Removed \(1\)/i)).toBeInTheDocument()
    expect(screen.getByText(/legacy-flow\.mmd/i)).toBeInTheDocument()

    const zipLink = screen.getByRole("link", { name: /Download all \(\.zip\)/i })
    expect(zipLink).toHaveAttribute("href", expect.stringContaining("/api/projects/proj-123/files.zip?v=2"))

    await user.click(screen.getByRole("button", { name: /^schema\.sql/i }))
    expect(onSelectFile).toHaveBeenCalledWith("food-delivery-app/database/schema.sql")
  })

  it("opens mobile file tree inside a Sheet and switches selection", async () => {
    const user = userEvent.setup()
    const onSelectFile = vi.fn()

    render(
      <FilesView
        projectId="proj-123"
        filesData={SAMPLE_FILES}
        loading={false}
        error={null}
        selectedFilePath="food-delivery-app/docs/design.md"
        onSelectFile={onSelectFile}
        onRetry={vi.fn()}
      />
    )

    await user.click(screen.getByRole("button", { name: /^Files$/i }))
    expect(await screen.findByText("Project Files")).toBeInTheDocument()
    const hldButtons = screen.getAllByRole("button", { name: /^hld\.mmd/i })
    await user.click(hldButtons[hldButtons.length - 1])
    expect(onSelectFile).toHaveBeenCalledWith("food-delivery-app/diagrams/hld.mmd")
  })

  it("renders error with retry action and empty state cleanly", async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()

    const { rerender } = render(
      <FilesView
        projectId="proj-123"
        filesData={null}
        loading={false}
        error="Failed to load virtual files"
        selectedFilePath={null}
        onSelectFile={vi.fn()}
        onRetry={onRetry}
      />
    )

    expect(screen.getByText("Failed to load virtual files")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Retry/i }))
    expect(onRetry).toHaveBeenCalledTimes(1)

    rerender(
      <FilesView
        projectId="proj-123"
        filesData={{ ...SAMPLE_FILES, files: [], removed_files: [] }}
        loading={false}
        error={null}
        selectedFilePath={null}
        onSelectFile={vi.fn()}
        onRetry={onRetry}
      />
    )
    expect(screen.getByText(/No compiled files available/i)).toBeInTheDocument()
  })
})
