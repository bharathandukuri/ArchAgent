import io
import json
import re
import zipfile
from typing import Literal

from pydantic import BaseModel, Field

from app.compilers import compile_all
from app.schemas.spec import ArchitectureSpec

FileDiffStatus = Literal["added", "changed", "unchanged"]


class VirtualFileOut(BaseModel):
    path: str
    name: str
    language: str
    status: FileDiffStatus = "unchanged"
    content: str


class CompiledFilesOut(BaseModel):
    project_slug: str
    version_num: int
    compared_to_version_num: int | None = None
    files: list[VirtualFileOut] = Field(default_factory=list)
    removed_files: list[str] = Field(default_factory=list)


def sanitize_filename(raw: str, fallback: str = "flow") -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", (raw or "").lower()).strip("-")
    return cleaned[:64] or fallback


def _build_raw_file_map(slug: str, spec: ArchitectureSpec) -> list[VirtualFileOut]:
    artifacts = compile_all(spec)
    items: list[VirtualFileOut] = [
        VirtualFileOut(
            path=f"{slug}/docs/design.md",
            name="design.md",
            language="markdown",
            content=artifacts.markdown_doc,
        ),
        VirtualFileOut(
            path=f"{slug}/diagrams/hld.mmd",
            name="hld.mmd",
            language="mermaid",
            content=artifacts.hld_mermaid,
        ),
        VirtualFileOut(
            path=f"{slug}/diagrams/erd.mmd",
            name="erd.mmd",
            language="mermaid",
            content=artifacts.erd_mermaid,
        ),
    ]

    used_names: set[str] = set()
    for idx, diag in enumerate(artifacts.sequence_diagrams, start=1):
        base_name = sanitize_filename(diag.name, fallback=f"flow-{idx}")
        candidate = f"{base_name}.mmd"
        suffix = 2
        while candidate in used_names:
            candidate = f"{base_name}-{suffix}.mmd"
            suffix += 1
        used_names.add(candidate)
        items.append(
            VirtualFileOut(
                path=f"{slug}/diagrams/sequences/{candidate}",
                name=candidate,
                language="mermaid",
                content=diag.code,
            )
        )

    items.extend(
        [
            VirtualFileOut(
                path=f"{slug}/database/schema.sql",
                name="schema.sql",
                language="sql",
                content=artifacts.sql_ddl,
            ),
            VirtualFileOut(
                path=f"{slug}/api/openapi.yaml",
                name="openapi.yaml",
                language="yaml",
                content=artifacts.openapi_yaml,
            ),
            VirtualFileOut(
                path=f"{slug}/spec/architecture.json",
                name="architecture.json",
                language="json",
                content=json.dumps(spec.model_dump(mode="json"), indent=2),
            ),
        ]
    )
    return items


def compile_project_files(
    *,
    slug: str,
    version_num: int,
    spec: ArchitectureSpec,
    baseline_spec: ArchitectureSpec | None = None,
    compared_to_version_num: int | None = None,
) -> CompiledFilesOut:
    """Compile virtual project files in memory and compare against baseline_spec if provided."""
    current_files = _build_raw_file_map(slug, spec)
    if baseline_spec is None:
        return CompiledFilesOut(
            project_slug=slug,
            version_num=version_num,
            compared_to_version_num=None,
            files=current_files,
            removed_files=[],
        )

    baseline_map = {f.path: f.content for f in _build_raw_file_map(slug, baseline_spec)}
    current_paths = {f.path for f in current_files}

    diffed: list[VirtualFileOut] = []
    for f in current_files:
        if f.path not in baseline_map:
            status: FileDiffStatus = "added"
        elif baseline_map[f.path] != f.content:
            status = "changed"
        else:
            status = "unchanged"
        diffed.append(f.model_copy(update={"status": status}))

    removed = sorted(path for path in baseline_map if path not in current_paths)
    return CompiledFilesOut(
        project_slug=slug,
        version_num=version_num,
        compared_to_version_num=compared_to_version_num,
        files=diffed,
        removed_files=removed,
    )


def build_files_zip_bytes(*, slug: str, spec: ArchitectureSpec) -> bytes:
    """Build an in-memory ZIP archive of all compiled project files."""
    files = _build_raw_file_map(slug, spec)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        for f in files:
            zf.writestr(f.path, f.content)
    return buf.getvalue()
