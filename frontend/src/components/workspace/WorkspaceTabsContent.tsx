import * as React from "react"

import { AssumptionsTable } from "@/components/AssumptionsTable"
import { ApiTab } from "@/components/workspace/ApiTab"
import { ArchitectureTab } from "@/components/workspace/ArchitectureTab"
import { DataTab } from "@/components/workspace/DataTab"
import type { DirectEditTarget } from "@/components/workspace/DirectEditDialogs"
import { DocTab } from "@/components/workspace/DocTab"
import { FilesView } from "@/components/workspace/FilesView"
import { FlowsTab } from "@/components/workspace/FlowsTab"
import { WorkspaceOverviewTab } from "@/components/workspace/WorkspaceOverviewTab"
import { downloadTextFile } from "@/lib/presets"
import type {
  ArchSpecData,
  CompiledArtifacts,
  OperationSpec,
  ProjectFilesResponse,
  ProjectWorkspaceResponse,
  ProposalOut,
  ScaleMetrics,
} from "@/types/arch"

export type WorkspaceTab =
  | "overview"
  | "hld"
  | "flows"
  | "data"
  | "api"
  | "assumptions"
  | "files"
  | "doc"

export function WorkspaceTabsBody({
  activeTab,
  workspace,
  displaySpec,
  displayArtifacts,
  proposal,
  scaleMetrics,
  hldCode,
  erdCode,
  seqIndex,
  seqCodes,
  markdownDraft,
  hasUnsavedDocEdits,
  savingAssumptions,
  filesData,
  filesLoading,
  filesError,
  selectedFilePath,
  onSelectTab,
  onSelectDirectTarget,
  onSelectSeqIndex,
  onChangeMarkdownDraft,
  onCopyText,
  onToast,
  onSaveAssumptions,
  onSelectFile,
  onRetryFiles,
  renderMermaidError,
}: {
  activeTab: WorkspaceTab
  workspace: ProjectWorkspaceResponse
  displaySpec?: ArchSpecData
  displayArtifacts: CompiledArtifacts
  proposal: ProposalOut | null
  scaleMetrics?: ScaleMetrics
  hldCode: string
  erdCode: string
  seqIndex: number
  seqCodes: string[]
  markdownDraft: string
  hasUnsavedDocEdits: boolean
  savingAssumptions: boolean
  filesData: ProjectFilesResponse | null
  filesLoading: boolean
  filesError: string | null
  selectedFilePath: string | null
  onSelectTab: (tab: WorkspaceTab) => void
  onSelectDirectTarget: (target: DirectEditTarget) => void
  onSelectSeqIndex: (idx: number) => void
  onChangeMarkdownDraft: (next: string) => void
  onCopyText: (text: string, label: string) => void
  onToast: (msg: string) => void
  onSaveAssumptions: (payload: {
    dau: number
    operations: OperationSpec[]
    retention_years: number
    p99_latency_ms: number
  }) => Promise<void>
  onSelectFile: (path: string) => void
  onRetryFiles: () => void
  renderMermaidError: (target: "hld" | "erd" | "seq", code: string) => (err: string) => React.ReactNode
}) {
  const vNum = workspace.version?.version_num ?? 0
  if (activeTab === "overview") {
    return (
      <WorkspaceOverviewTab
        title={workspace.project.title}
        spec={displaySpec}
        scale={scaleMetrics}
        flowCount={displayArtifacts.sequence_diagrams.length}
        onSelectTab={onSelectTab}
      />
    )
  }
  if (activeTab === "hld") {
    return (
      <ArchitectureTab
        hldCode={hldCode}
        nodes={displaySpec?.hld?.nodes ?? []}
        scaleMetrics={scaleMetrics}
        proposal={proposal}
        renderError={renderMermaidError("hld", hldCode)}
        onSelectNode={(node) => onSelectDirectTarget({ type: "node", node })}
      />
    )
  }
  if (activeTab === "flows") {
    return (
      <FlowsTab
        diagrams={displayArtifacts.sequence_diagrams}
        seqCodes={seqCodes}
        seqIndex={seqIndex}
        onSelectIndex={onSelectSeqIndex}
        renderError={renderMermaidError("seq", seqCodes[seqIndex] ?? "")}
      />
    )
  }
  if (activeTab === "data") {
    return (
      <DataTab
        erdCode={erdCode}
        tables={displaySpec?.erd?.tables ?? []}
        sqlDdl={displayArtifacts.sql_ddl}
        proposal={proposal}
        renderError={renderMermaidError("erd", erdCode)}
        onSelectTable={(table) => onSelectDirectTarget({ type: "table", table })}
        onCopySql={() => onCopyText(displayArtifacts.sql_ddl, "SQL DDL")}
        onDownloadSql={() => {
          downloadTextFile(`${workspace.project.slug}-v${vNum}.sql`, displayArtifacts.sql_ddl, "text/sql")
          onToast("Downloaded SQL DDL")
        }}
      />
    )
  }
  if (activeTab === "api") {
    return (
      <ApiTab
        endpoints={displaySpec?.api?.endpoints ?? []}
        openapiYaml={displayArtifacts.openapi_yaml}
        proposal={proposal}
        onSelectEndpoint={(endpoint) => onSelectDirectTarget({ type: "endpoint", endpoint })}
        onCopyYaml={() => onCopyText(displayArtifacts.openapi_yaml, "OpenAPI YAML")}
        onDownloadYaml={() => {
          downloadTextFile(`${workspace.project.slug}-openapi-v${vNum}.yaml`, displayArtifacts.openapi_yaml, "application/yaml")
          onToast("Downloaded OpenAPI YAML")
        }}
      />
    )
  }
  if (activeTab === "assumptions" && scaleMetrics) {
    return <AssumptionsTable scale={scaleMetrics} operations={displaySpec?.operations ?? []} saving={savingAssumptions} onSave={onSaveAssumptions} />
  }
  if (activeTab === "files") {
    return <FilesView projectId={workspace.project.id} filesData={filesData} loading={filesLoading} error={filesError} selectedFilePath={selectedFilePath} onSelectFile={onSelectFile} onRetry={onRetryFiles} />
  }
  return (
    <DocTab
      markdownDraft={markdownDraft}
      hasUnsavedDocEdits={hasUnsavedDocEdits}
      onChangeDraft={onChangeMarkdownDraft}
      onResetDraft={() => onChangeMarkdownDraft(displayArtifacts.markdown_doc)}
      onCopyMarkdown={() => onCopyText(markdownDraft, "Markdown")}
      onDownloadMarkdown={() => {
        downloadTextFile(`${workspace.project.slug}-v${vNum}.md`, markdownDraft, "text/markdown")
        onToast("Downloaded Design Doc (.md)")
      }}
    />
  )
}
