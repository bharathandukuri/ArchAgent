from collections import defaultdict

from app.compilers.mermaid_sanitizer import sanitize_mermaid_id, sanitize_mermaid_label
from app.schemas.diff import SpecDiff
from app.schemas.spec import HLDSpec

LAYER_TITLES = {
    "edge": "Edge & Clients",
    "compute": "Compute & Services",
    "async": "Messaging & Async",
    "data": "Data & Caching",
    "external": "External Systems",
}

LAYER_ORDER = ["edge", "compute", "async", "data", "external"]


def _node_shape(safe_id: str, label: str, tech: str, kind: str) -> str:
    full_label = sanitize_mermaid_label(f"{label} ({tech})" if tech else label)
    if kind in ("database", "object_store"):
        return f'{safe_id}[("{full_label}")]'
    if kind == "queue":
        return f'{safe_id}[["{full_label}"]]'
    if kind == "cache":
        return f'{safe_id}(("{full_label}"))'
    if kind == "sandbox":
        return f'{safe_id}{{{{"{full_label}"}}}}'
    if kind == "client":
        return f'{safe_id}(["{full_label}"])'
    return f'{safe_id}["{full_label}"]'


def compile_hld_mermaid(hld: HLDSpec, highlight: SpecDiff | None = None) -> str:
    """Compile HLDSpec into a layered Mermaid flowchart TD diagram."""
    lines: list[str] = ["flowchart TD"]

    by_layer: dict[str, list] = defaultdict(list)
    for node in hld.nodes:
        by_layer[node.layer].append(node)

    for layer in LAYER_ORDER:
        nodes = by_layer.get(layer, [])
        if not nodes:
            continue
        title = LAYER_TITLES.get(layer, layer.title())
        lines.append(f'  subgraph {sanitize_mermaid_id("layer_" + layer)}["{title}"]')
        for node in nodes:
            safe_id = sanitize_mermaid_id(node.id)
            lines.append(f"    {_node_shape(safe_id, node.label, node.technology, node.kind)}")
        lines.append("  end")

    for edge in hld.edges:
        src = sanitize_mermaid_id(edge.source)
        dst = sanitize_mermaid_id(edge.target)
        edge_text = sanitize_mermaid_label(
            f"{edge.protocol}: {edge.label}" if edge.protocol else edge.label
        )
        arrow = "-.->" if edge.async_flow else "-->"
        lines.append(f"  {src} {arrow}|{edge_text}| {dst}")

    if highlight is not None and (highlight.added_nodes or highlight.changed_nodes):
        lines.append("  classDef added fill:#dcfce7,stroke:#16a34a,stroke-width:2px,color:#14532d;")
        lines.append("  classDef changed fill:#fef9c3,stroke:#ca8a04,stroke-width:2px,color:#713f12;")
        for nid in highlight.added_nodes:
            lines.append(f"  class {sanitize_mermaid_id(nid)} added;")
        for nid in highlight.changed_nodes:
            lines.append(f"  class {sanitize_mermaid_id(nid)} changed;")

    return "\n".join(lines)
