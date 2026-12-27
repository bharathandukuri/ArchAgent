import re

RESERVED_MERMAID_IDS = frozenset(
    {
        "end",
        "graph",
        "subgraph",
        "flowchart",
        "class",
        "style",
        "click",
        "call",
        "default",
        "linkstyle",
        "classdef",
    }
)


def sanitize_mermaid_id(raw_id: str) -> str:
    """Convert any identifier into a safe Mermaid node/participant/table ID."""
    cleaned = re.sub(r"[^A-Za-z0-9_]+", "_", raw_id.strip())
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    if not cleaned:
        cleaned = "node"
    if cleaned[0].isdigit():
        cleaned = f"n_{cleaned}"
    if cleaned.lower() in RESERVED_MERMAID_IDS:
        cleaned = f"node_{cleaned}"
    return cleaned


def sanitize_mermaid_label(raw_label: str) -> str:
    """Escape characters that break Mermaid node/edge labels."""
    text = raw_label.replace("\r\n", " ").replace("\n", " ")
    text = text.replace('"', "'")
    text = text.replace("[", "(").replace("]", ")")
    text = text.replace("|", "/")
    text = text.replace("<", "&lt;").replace(">", "&gt;")
    return re.sub(r"\s+", " ", text).strip()


def sanitize_erd_type(raw_type: str) -> str:
    """Normalize SQL types for Mermaid erDiagram attribute syntax."""
    cleaned = re.sub(r"[^A-Za-z0-9]+", "_", raw_type.strip())
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    return cleaned or "string"


def sanitize_sequence_message(raw_msg: str) -> str:
    """Normalize sequence diagram message labels."""
    text = raw_msg.replace("\r\n", " ").replace("\n", " ")
    text = text.replace(";", ",").replace("#", "")
    return re.sub(r"\s+", " ", text).strip()
