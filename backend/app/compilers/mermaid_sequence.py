from app.compilers.mermaid_sanitizer import (
    sanitize_mermaid_id,
    sanitize_mermaid_label,
    sanitize_sequence_message,
)
from app.schemas.spec import HLDNode, SequenceDiagramArtifact, SequenceFlow


def compile_sequence_mermaid(
    flow: SequenceFlow,
    nodes_by_id: dict[str, HLDNode] | None = None,
) -> SequenceDiagramArtifact:
    """Compile a single SequenceFlow into a Mermaid sequenceDiagram."""
    lines: list[str] = ["sequenceDiagram"]
    seen_participants: list[str] = []
    for step in flow.steps:
        for pid in (step.from_id, step.to_id):
            if pid not in seen_participants:
                seen_participants.append(pid)

    for pid in seen_participants:
        safe_pid = sanitize_mermaid_id(pid)
        if nodes_by_id and pid in nodes_by_id:
            label = sanitize_mermaid_label(nodes_by_id[pid].label)
            lines.append(f"  participant {safe_pid} as {label}")
        else:
            lines.append(f"  participant {safe_pid}")

    for step in flow.steps:
        src = sanitize_mermaid_id(step.from_id)
        dst = sanitize_mermaid_id(step.to_id)
        if step.is_return:
            arrow = "-->>"
        elif step.is_async:
            arrow = "-)"
        else:
            arrow = "->>"
        msg = sanitize_sequence_message(step.message)
        lines.append(f"  {src}{arrow}{dst}: {msg}")

    return SequenceDiagramArtifact(
        name=flow.name,
        description=flow.description,
        code="\n".join(lines),
    )
