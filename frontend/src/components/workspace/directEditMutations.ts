import type { ColumnSpec, EndpointSpec, HLDNode, MutationBatch, TableSpec } from "@/types/arch"

export type DirectEditTarget =
  | { type: "node"; node: HLDNode }
  | { type: "table"; table: TableSpec }
  | { type: "endpoint"; endpoint: EndpointSpec }
  | null

export function buildAskAiPrompt(target: NonNullable<DirectEditTarget>): string {
  if (target.type === "node") {
    return `Explain or improve the "${target.node.label}" (${target.node.id}) component.`
  }
  if (target.type === "table") {
    return `Review the "${target.table.name}" table schema and suggest improvements.`
  }
  return `Review the "${target.endpoint.method} ${target.endpoint.path}" API endpoint.`
}

export function buildUpsertBatch(
  target: NonNullable<DirectEditTarget>,
  fields: {
    nodeLabel: string
    nodeTech: string
    nodeJustification: string
    nodeResponsibilities: string
    tableDesc: string
    tableColsText: string
    epSummary: string
    epAuth: string
  }
): MutationBatch {
  if (target.type === "node") {
    return {
      change_summary: `Edited component ${target.node.id}`,
      operations: [
        {
          op: "upsert_node",
          node: {
            ...target.node,
            label: fields.nodeLabel.trim() || target.node.label,
            technology: fields.nodeTech.trim() || target.node.technology,
            justification: fields.nodeJustification.trim() || undefined,
            responsibilities: fields.nodeResponsibilities
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          },
        },
      ],
    }
  }
  if (target.type === "table") {
    const parsedCols: ColumnSpec[] = fields.tableColsText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name = "id", type = "text", ...flags] = line.split(":").map((p) => p.trim())
        const lower = flags.map((f) => f.toLowerCase())
        return { name, type, primary_key: lower.includes("pk"), nullable: lower.includes("null") }
      })
    return {
      change_summary: `Edited table ${target.table.name}`,
      operations: [
        {
          op: "upsert_table",
          table: {
            ...target.table,
            description: fields.tableDesc.trim(),
            columns: parsedCols.length > 0 ? parsedCols : target.table.columns,
          },
        },
      ],
    }
  }
  return {
    change_summary: `Edited endpoint ${target.endpoint.method} ${target.endpoint.path}`,
    operations: [
      {
        op: "upsert_endpoint",
        endpoint: {
          ...target.endpoint,
          summary: fields.epSummary.trim() || target.endpoint.summary,
          auth: fields.epAuth.trim() || "none",
        },
      },
    ],
  }
}

export function buildRemoveBatch(target: NonNullable<DirectEditTarget>): MutationBatch {
  if (target.type === "node") {
    return {
      change_summary: `Removed component ${target.node.id}`,
      operations: [{ op: "remove_node", node_id: target.node.id }],
    }
  }
  if (target.type === "table") {
    return {
      change_summary: `Removed table ${target.table.name}`,
      operations: [{ op: "remove_table", table_name: target.table.name }],
    }
  }
  return {
    change_summary: `Removed endpoint ${target.endpoint.method} ${target.endpoint.path}`,
    operations: [{ op: "remove_endpoint", method: target.endpoint.method, path: target.endpoint.path }],
  }
}
