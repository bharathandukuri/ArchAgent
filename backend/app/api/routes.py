import asyncio
import json
import re
import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.compilers import compile_all
from app.compilers.files_compiler import (
    CompiledFilesOut,
    build_files_zip_bytes,
    compile_project_files,
)
from app.db.models import AgentRun, Project, SpecVersion
from app.db.repository import ProjectRepository
from app.db.session import get_db_session
from app.llm.ollama_client import OllamaClient, OllamaUnavailableError
from app.llm.pipeline import ArchPipeline, PipelineError, make_stream_event
from app.schemas.diff import SpecDiff, compute_spec_diff
from app.schemas.mutations import MutationBatch, MutationError, apply_mutations
from app.schemas.sizing import recalculate_spec_assumptions
from app.schemas.spec import (
    ArchitectureSpec,
    CompiledArtifacts,
    OperationSpec,
    ScaleMetrics,
    UserGivenScale,
)
from app.validators.spec_validator import SpecValidationError, validate_architecture_spec

router = APIRouter(prefix="/api")


class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=5, max_length=4000)
    scale_overrides: UserGivenScale | ScaleMetrics | None = None
    model: str | None = None
    agent_models: dict[str, str] | None = None


class StartProjectRunRequest(BaseModel):
    kind: str = Field(pattern="^(regenerate|refine|plan_scale)$")
    prompt: str = Field(default="", max_length=4000)
    base_version_num: int | None = None
    propose: bool = True
    multiplier: int | None = Field(default=None, ge=2, le=1000)
    target_dau: int | None = Field(default=None, ge=1)
    scale_overrides: UserGivenScale | ScaleMetrics | None = None
    model: str | None = None
    agent_models: dict[str, str] | None = None


class UpdateAssumptionsRequest(BaseModel):
    dau: int | None = Field(default=None, ge=1)
    operations: list[OperationSpec] | None = None
    retention_years: int | None = Field(default=None, ge=1, le=50)
    p99_latency_ms: int | None = Field(default=None, ge=1)
    availability_sla: str | None = None
    base_version_num: int | None = None


class RefineRequest(BaseModel):
    query: str = Field(min_length=2, max_length=4000)
    base_version_num: int | None = None
    propose: bool = False
    model: str | None = None


class ScalePlanRequest(BaseModel):
    multiplier: int | None = Field(default=None, ge=2, le=1000)
    target_dau: int | None = Field(default=None, ge=1)
    base_version_num: int | None = None
    propose: bool = False
    model: str | None = None


class DirectEditRequest(BaseModel):
    base_version_num: int | None = None
    change_summary: str = Field(default="Direct manual edit", min_length=1, max_length=255)
    operations: MutationBatch | None = None
    spec: dict[str, Any] | None = None


class AcceptProposalRequest(BaseModel):
    base_version_num: int | None = None
    user_prompt: str = Field(min_length=1, max_length=4000)
    change_summary: str = Field(min_length=1, max_length=255)
    spec: dict[str, Any]


class RestoreVersionRequest(BaseModel):
    version_num: int = Field(ge=1)


class ProposalOut(BaseModel):
    base_version_num: int
    user_prompt: str
    change_summary: str
    answer: str
    bottleneck: str | None = None
    added_or_changed: list[str] = Field(default_factory=list)
    diff: SpecDiff
    proposed_spec: dict[str, Any]
    artifacts: CompiledArtifacts


class VersionDiffResponse(BaseModel):
    from_version: int
    to_version: int
    diff: SpecDiff


class MermaidRepairRequest(BaseModel):
    code: str = Field(min_length=1)
    error: str = Field(min_length=1)
    model: str | None = None


class MermaidRepairResponse(BaseModel):
    repaired_code: str


class ProjectRenameRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)


class ProjectMatchRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=4000)


class ProjectMatchOut(BaseModel):
    project: "ProjectSummaryOut"
    score: float
    reason: str


class MergeProjectsRequest(BaseModel):
    target_project_id: uuid.UUID
    source_project_ids: list[uuid.UUID] = Field(min_length=1)
    new_title: str | None = Field(default=None, max_length=255)


class RegenerateRequest(BaseModel):
    prompt: str = Field(min_length=5, max_length=4000)
    scale_overrides: UserGivenScale | ScaleMetrics | None = None
    base_version_num: int | None = None
    model: str | None = None


class AgentRunSummaryOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    kind: str
    status: str
    user_prompt: str
    current_agent: str | None = None
    failed_agent: str | None = None
    progress: int = 0
    error_message: str | None = None
    created_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None


class AgentRunDetailOut(AgentRunSummaryOut):
    result_data: dict[str, Any] | None = None
    events: list[dict[str, Any]] = Field(default_factory=list)


class RunStartedResponse(BaseModel):
    project: "ProjectSummaryOut"
    run: AgentRunSummaryOut


class ProjectSummaryOut(BaseModel):
    id: uuid.UUID
    title: str
    slug: str
    status: str = "ready"
    prompt_excerpt: str
    latest_version_num: int
    latest_run: AgentRunSummaryOut | None = None
    created_at: datetime
    updated_at: datetime


class SpecVersionSummaryOut(BaseModel):
    id: uuid.UUID
    version_num: int
    parent_version_id: uuid.UUID | None = None
    user_prompt: str = ""
    change_summary: str
    created_at: datetime


class SpecVersionOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    version_num: int
    parent_version_id: uuid.UUID | None
    user_prompt: str
    scale_metrics: dict[str, Any]
    arch_spec: dict[str, Any]
    change_summary: str
    created_at: datetime


class ProjectWorkspaceResponse(BaseModel):
    project: ProjectSummaryOut
    version: SpecVersionOut | None = None
    versions: list[SpecVersionSummaryOut] = Field(default_factory=list)
    artifacts: CompiledArtifacts | None = None
    active_run: AgentRunSummaryOut | None = None
    runs: list[AgentRunSummaryOut] = Field(default_factory=list)


class RefineResponse(BaseModel):
    mutated: bool
    answer: str
    project: ProjectSummaryOut
    version: SpecVersionOut
    versions: list[SpecVersionSummaryOut]
    artifacts: CompiledArtifacts


class ScalePlanResponse(RefineResponse):
    bottleneck: str
    added_or_changed: list[str]


def _get_pipeline(request: Request) -> ArchPipeline:
    settings = request.app.state.settings
    client = OllamaClient(settings)
    return ArchPipeline(client=client, settings=settings)


def _to_run_summary(run: AgentRun) -> AgentRunSummaryOut:
    return AgentRunSummaryOut(
        id=run.id,
        project_id=run.project_id,
        kind=run.kind,
        status=run.status,
        user_prompt=run.user_prompt,
        current_agent=run.current_agent,
        failed_agent=run.failed_agent,
        progress=run.progress,
        error_message=run.error_message,
        created_at=run.created_at,
        started_at=run.started_at,
        finished_at=run.finished_at,
    )


def _to_project_summary(project: Project) -> ProjectSummaryOut:
    latest_num = max((v.version_num for v in project.versions), default=0)
    latest_run_obj = project.runs[-1] if getattr(project, "runs", None) else None
    raw_prompt = (
        project.versions[0].user_prompt
        if project.versions
        else (latest_run_obj.user_prompt if latest_run_obj is not None else "")
    )
    clean_prompt = " ".join(raw_prompt.split())
    excerpt = f"{clean_prompt[:157]}..." if len(clean_prompt) > 160 else clean_prompt
    return ProjectSummaryOut(
        id=project.id,
        title=project.title,
        slug=project.slug,
        status=getattr(project, "status", "ready") or "ready",
        prompt_excerpt=excerpt,
        latest_version_num=latest_num,
        latest_run=_to_run_summary(latest_run_obj) if latest_run_obj is not None else None,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


def _to_version_out(v: SpecVersion) -> SpecVersionOut:
    return SpecVersionOut(
        id=v.id,
        project_id=v.project_id,
        version_num=v.version_num,
        parent_version_id=v.parent_version_id,
        user_prompt=v.user_prompt,
        scale_metrics=v.scale_metrics,
        arch_spec=v.arch_spec,
        change_summary=v.change_summary,
        created_at=v.created_at,
    )


def _build_workspace_response(
    project: Project, target_version: SpecVersion | None
) -> ProjectWorkspaceResponse:
    runs_list = [_to_run_summary(r) for r in (getattr(project, "runs", None) or [])]
    active_run = next(
        (r for r in reversed(runs_list) if r.status in ("queued", "generating")),
        runs_list[-1] if runs_list else None,
    )
    if target_version is None:
        return ProjectWorkspaceResponse(
            project=_to_project_summary(project),
            version=None,
            versions=[],
            artifacts=None,
            active_run=active_run,
            runs=runs_list,
        )

    spec = ArchitectureSpec.model_validate(target_version.arch_spec)
    artifacts = compile_all(spec)
    return ProjectWorkspaceResponse(
        project=_to_project_summary(project),
        version=_to_version_out(target_version),
        versions=[
            SpecVersionSummaryOut(
                id=v.id,
                version_num=v.version_num,
                parent_version_id=v.parent_version_id,
                user_prompt=v.user_prompt,
                change_summary=v.change_summary,
                created_at=v.created_at,
            )
            for v in project.versions
        ],
        artifacts=artifacts,
        active_run=active_run,
        runs=runs_list,
    )


@router.get("/health")
async def health_check(request: Request, session: AsyncSession = Depends(get_db_session)) -> dict[str, Any]:
    db_status = "ok"
    try:
        await session.execute(text("SELECT 1"))
    except Exception:
        db_status = "error"

    settings = request.app.state.settings
    ollama_ok, models = await OllamaClient(settings).health_check()
    return {
        "status": "ok" if db_status == "ok" else "degraded",
        "db": db_status,
        "ollama": "ok" if ollama_ok else "unreachable",
        "ollama_model": settings.ollama_model,
        "available_models": models,
    }


@router.get("/projects", response_model=list[ProjectSummaryOut])
async def list_projects(session: AsyncSession = Depends(get_db_session)) -> list[ProjectSummaryOut]:
    repo = ProjectRepository(session)
    projects = await repo.list_projects()
    return [_to_project_summary(p) for p in projects]


@router.post("/projects/generate", response_model=ProjectWorkspaceResponse, status_code=status.HTTP_201_CREATED)
async def generate_project(
    body: GenerateRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> ProjectWorkspaceResponse:
    pipeline = _get_pipeline(request)
    try:
        gen_result = await pipeline.generate(
            body.prompt,
            scale_overrides=body.scale_overrides,
            model=body.model,
        )
    except OllamaUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except PipelineError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    repo = ProjectRepository(session)
    project, version = await repo.create_project_with_version(
        user_prompt=body.prompt,
        spec=gen_result.spec,
    )
    loaded = await repo.get_project(project.id)
    assert loaded is not None
    return _build_workspace_response(loaded, version)


def _sse_stream_with_disconnect(
    request: Request,
    queue: asyncio.Queue[str | None],
    worker_coro,
) -> StreamingResponse:
    task = asyncio.create_task(worker_coro)

    async def event_stream():
        try:
            while True:
                if await request.is_disconnected():
                    task.cancel()
                    break
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=0.5)
                except asyncio.TimeoutError:
                    continue
                if item is None:
                    break
                yield item
        except asyncio.CancelledError:
            task.cancel()
            raise
        finally:
            if not task.done():
                task.cancel()
                try:
                    await task
                except (asyncio.CancelledError, Exception):
                    pass

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@router.post("/projects/generate/stream")
async def generate_project_stream(
    body: GenerateRequest,
    request: Request,
) -> StreamingResponse:
    pipeline = _get_pipeline(request)
    session_factory = request.app.state.session_factory
    queue: asyncio.Queue[str | None] = asyncio.Queue()

    async def on_event(event: dict[str, Any]) -> None:
        await queue.put(f"data: {json.dumps(event)}\n\n")

    async def worker() -> None:
        try:
            gen_result = await pipeline.generate(
                body.prompt,
                scale_overrides=body.scale_overrides,
                model=body.model,
                on_event=on_event,
            )
            await on_event(
                make_stream_event(
                    "stage_start",
                    stage="compiling",
                    attempt=1,
                    message="Compiling Mermaid diagrams, SQL DDL, and OpenAPI spec...",
                )
            )
            async with session_factory() as session:
                repo = ProjectRepository(session)
                project, version = await repo.create_project_with_version(
                    user_prompt=body.prompt,
                    spec=gen_result.spec,
                )
                loaded = await repo.get_project(project.id)
                assert loaded is not None
                workspace = _build_workspace_response(loaded, version)

            await on_event(
                make_stream_event(
                    "stage_done",
                    stage="compiling",
                    attempt=1,
                    duration_ms=0,
                    prompt_tokens=0,
                    output_tokens=0,
                )
            )
            await on_event(
                make_stream_event(
                    "complete",
                    stage="compiling",
                    attempt=1,
                    data=workspace.model_dump(mode="json"),
                )
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            await on_event(
                make_stream_event(
                    "error",
                    stage="system",
                    attempt=1,
                    message=str(exc),
                )
            )
        finally:
            await queue.put(None)

    return _sse_stream_with_disconnect(request, queue, worker())


_STOPWORDS = frozenset(
    {
        "a", "an", "the", "and", "or", "for", "with", "to", "of", "in", "on", "by",
        "design", "build", "create", "system", "app", "application", "service",
        "platform", "backend", "api", "architecture", "using", "that", "this",
    }
)


def _significant_tokens(text: str) -> set[str]:
    words = re.findall(r"[a-z0-9]+", text.lower())
    return {w for w in words if len(w) >= 3 and w not in _STOPWORDS}


@router.post("/projects/match", response_model=list[ProjectMatchOut])
async def match_existing_projects(
    body: ProjectMatchRequest,
    session: AsyncSession = Depends(get_db_session),
) -> list[ProjectMatchOut]:
    repo = ProjectRepository(session)
    projects = await repo.list_projects()
    query_tokens = _significant_tokens(body.prompt)
    if not query_tokens:
        return []

    matches: list[ProjectMatchOut] = []
    for proj in projects:
        title_tokens = _significant_tokens(proj.title)
        prompt_tokens = _significant_tokens(proj.versions[0].user_prompt if proj.versions else "")
        cand_tokens = title_tokens | prompt_tokens
        if not cand_tokens:
            continue
        overlap = query_tokens & cand_tokens
        if not overlap:
            continue
        jaccard = len(overlap) / len(query_tokens | cand_tokens)
        title_overlap = len(query_tokens & title_tokens) / max(len(title_tokens), 1)
        score = round(max(jaccard, title_overlap * 0.85), 3)
        if score >= 0.25 or title_overlap >= 0.5:
            matches.append(
                ProjectMatchOut(
                    project=_to_project_summary(proj),
                    score=score,
                    reason=f"Matches: {', '.join(sorted(overlap)[:4])}",
                )
            )
    matches.sort(key=lambda m: m.score, reverse=True)
    return matches[:3]


@router.post("/projects/merge", response_model=ProjectWorkspaceResponse)
async def merge_projects(
    body: MergeProjectsRequest,
    session: AsyncSession = Depends(get_db_session),
) -> ProjectWorkspaceResponse:
    if body.target_project_id in body.source_project_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="target_project_id cannot appear in source_project_ids",
        )
    unique_sources = list(dict.fromkeys(body.source_project_ids))
    repo = ProjectRepository(session)
    target = await repo.get_project(body.target_project_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target project not found")

    sources: list[Project] = []
    for src_id in unique_sources:
        src = await repo.get_project(src_id)
        if src is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Source project not found: {src_id}",
            )
        sources.append(src)

    merged = await repo.merge_projects(
        target_project=target,
        source_projects=sources,
        new_title=body.new_title,
    )
    return _build_workspace_response(merged, merged.versions[-1])


@router.post("/runs/generate", response_model=RunStartedResponse, status_code=status.HTTP_202_ACCEPTED)
async def enqueue_generate_run(
    body: GenerateRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> RunStartedResponse:
    repo = ProjectRepository(session)
    req_payload = {
        "scale_overrides": body.scale_overrides.model_dump(mode="json") if body.scale_overrides else None,
        "model": body.model,
        "agent_models": body.agent_models,
    }
    project, run = await repo.create_queued_project_and_run(
        user_prompt=body.prompt,
        kind="generate",
        request_payload=req_payload,
    )
    reloaded = await repo.get_project(project.id)
    assert reloaded is not None
    await request.app.state.run_manager.enqueue(run.id)
    return RunStartedResponse(
        project=_to_project_summary(reloaded),
        run=_to_run_summary(run),
    )


@router.post("/projects/{project_id}/runs", response_model=RunStartedResponse, status_code=status.HTTP_202_ACCEPTED)
async def enqueue_project_run(
    project_id: uuid.UUID,
    body: StartProjectRunRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> RunStartedResponse:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    if body.kind in ("refine", "plan_scale") and not project.versions:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Cannot refine or scale a project before version 1 exists",
        )
    user_prompt = body.prompt.strip()
    if body.kind == "plan_scale" and not user_prompt:
        label = f"{body.multiplier}x" if body.multiplier else f"{body.target_dau} DAU"
        user_prompt = f"Plan for scale: {label}"
    elif not user_prompt:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="prompt is required")

    req_payload = {
        "base_version_num": body.base_version_num,
        "propose": body.propose,
        "multiplier": body.multiplier,
        "target_dau": body.target_dau,
        "scale_overrides": body.scale_overrides.model_dump(mode="json") if body.scale_overrides else None,
        "model": body.model,
        "agent_models": body.agent_models,
    }
    run = await repo.create_run_for_project(
        project=project,
        kind=body.kind,
        user_prompt=user_prompt,
        request_payload=req_payload,
    )
    reloaded = await repo.get_project(project_id)
    assert reloaded is not None
    await request.app.state.run_manager.enqueue(run.id)
    return RunStartedResponse(
        project=_to_project_summary(reloaded),
        run=_to_run_summary(run),
    )


@router.get("/runs/{run_id}", response_model=AgentRunDetailOut)
async def get_run_detail(
    run_id: uuid.UUID,
    after_id: int = 0,
    session: AsyncSession = Depends(get_db_session),
) -> AgentRunDetailOut:
    repo = ProjectRepository(session)
    run = await repo.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    events = await repo.get_run_events(run_id, after_id=after_id)
    from app.runs.manager import RunManager

    summary = _to_run_summary(run)
    return AgentRunDetailOut(
        **summary.model_dump(),
        result_data=run.result_data,
        events=[RunManager._serialize_db_event(e) for e in events],
    )


@router.get("/runs/{run_id}/stream")
async def stream_run_events(
    run_id: uuid.UUID,
    request: Request,
    after_id: int = 0,
    session: AsyncSession = Depends(get_db_session),
) -> StreamingResponse:
    repo = ProjectRepository(session)
    run = await repo.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")

    header_last = request.headers.get("last-event-id")
    cursor = int(header_last) if header_last and header_last.isdigit() else after_id
    return StreamingResponse(
        request.app.state.run_manager.subscribe_and_replay(run_id, after_id=cursor),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/runs/{run_id}/cancel", response_model=AgentRunSummaryOut)
async def cancel_background_run(
    run_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> AgentRunSummaryOut:
    repo = ProjectRepository(session)
    run = await repo.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    await request.app.state.run_manager.cancel_run(run_id)
    updated = await repo.get_run(run_id)
    assert updated is not None
    return _to_run_summary(updated)


@router.post("/runs/{run_id}/retry", response_model=AgentRunSummaryOut)
async def retry_background_run(
    run_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> AgentRunSummaryOut:
    retried = await request.app.state.run_manager.retry_run(run_id)
    if retried is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    return _to_run_summary(retried)


@router.get("/projects/{project_id}", response_model=ProjectWorkspaceResponse)
async def get_project(
    project_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
) -> ProjectWorkspaceResponse:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    latest_v = project.versions[-1] if project.versions else None
    return _build_workspace_response(project, latest_v)


@router.patch("/projects/{project_id}", response_model=ProjectSummaryOut)
async def rename_project(
    project_id: uuid.UUID,
    body: ProjectRenameRequest,
    session: AsyncSession = Depends(get_db_session),
) -> ProjectSummaryOut:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    updated = await repo.rename_project(project, body.title)
    return _to_project_summary(updated)


@router.delete("/projects/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project(
    project_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
) -> None:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    await repo.delete_project(project)


@router.post("/projects/{project_id}/regenerate", response_model=ProjectWorkspaceResponse)
async def regenerate_project(
    project_id: uuid.UUID,
    body: RegenerateRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> ProjectWorkspaceResponse:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    base_version = (
        next((v for v in project.versions if v.version_num == body.base_version_num), None)
        if body.base_version_num is not None
        else project.versions[-1]
    )
    if base_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Base version not found")

    pipeline = _get_pipeline(request)
    try:
        gen_result = await pipeline.generate(
            body.prompt,
            scale_overrides=body.scale_overrides,
            model=body.model,
        )
    except OllamaUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except PipelineError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    new_version = await repo.add_version(
        project=project,
        parent_version=base_version,
        user_prompt=body.prompt,
        spec=gen_result.spec,
        change_summary="Regenerated from updated requirements",
        requirements=body.prompt,
    )
    reloaded = await repo.get_project(project_id)
    assert reloaded is not None
    return _build_workspace_response(reloaded, new_version)


@router.post("/projects/{project_id}/regenerate/stream")
async def regenerate_project_stream(
    project_id: uuid.UUID,
    body: RegenerateRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> StreamingResponse:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    base_version = (
        next((v for v in project.versions if v.version_num == body.base_version_num), None)
        if body.base_version_num is not None
        else project.versions[-1]
    )
    if base_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Base version not found")

    base_version_id = base_version.id
    pipeline = _get_pipeline(request)
    session_factory = request.app.state.session_factory
    queue: asyncio.Queue[str | None] = asyncio.Queue()

    async def on_event(event: dict[str, Any]) -> None:
        await queue.put(f"data: {json.dumps(event)}\n\n")

    async def worker() -> None:
        try:
            gen_result = await pipeline.generate(
                body.prompt,
                scale_overrides=body.scale_overrides,
                model=body.model,
                on_event=on_event,
            )
            await on_event(
                make_stream_event(
                    "stage_start",
                    stage="compiling",
                    attempt=1,
                    message="Compiling regenerated architecture...",
                )
            )
            async with session_factory() as worker_session:
                worker_repo = ProjectRepository(worker_session)
                loaded_project = await worker_repo.get_project(project_id)
                assert loaded_project is not None
                parent_v = next(v for v in loaded_project.versions if v.id == base_version_id)
                new_version = await worker_repo.add_version(
                    project=loaded_project,
                    parent_version=parent_v,
                    user_prompt=body.prompt,
                    spec=gen_result.spec,
                    change_summary="Regenerated from updated requirements",
                    requirements=body.prompt,
                )
                loaded_project = await worker_repo.get_project(project_id)
                assert loaded_project is not None
                workspace = _build_workspace_response(loaded_project, new_version)

            await on_event(
                make_stream_event(
                    "stage_done",
                    stage="compiling",
                    attempt=1,
                    duration_ms=0,
                    prompt_tokens=0,
                    output_tokens=0,
                )
            )
            await on_event(
                make_stream_event(
                    "complete",
                    stage="compiling",
                    attempt=1,
                    data=workspace.model_dump(mode="json"),
                )
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            await on_event(
                make_stream_event(
                    "error",
                    stage="system",
                    attempt=1,
                    message=str(exc),
                )
            )
        finally:
            await queue.put(None)

    return _sse_stream_with_disconnect(request, queue, worker())


@router.get("/projects/{project_id}/versions/{version_num}", response_model=ProjectWorkspaceResponse)
async def get_project_version(
    project_id: uuid.UUID,
    version_num: int,
    session: AsyncSession = Depends(get_db_session),
) -> ProjectWorkspaceResponse:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    version = next((v for v in project.versions if v.version_num == version_num), None)
    if version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Version not found")
    return _build_workspace_response(project, version)


@router.post("/projects/{project_id}/refine", response_model=RefineResponse)
async def refine_project(
    project_id: uuid.UUID,
    body: RefineRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> RefineResponse:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    base_version = (
        next((v for v in project.versions if v.version_num == body.base_version_num), None)
        if body.base_version_num is not None
        else project.versions[-1]
    )
    if base_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Base version not found")

    current_spec = ArchitectureSpec.model_validate(base_version.arch_spec)
    original_req = base_version.requirements or base_version.user_prompt
    pipeline = _get_pipeline(request)
    try:
        res = await pipeline.refine(
            current_spec,
            body.query,
            original_requirements=original_req,
            model=body.model,
        )
    except OllamaUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except PipelineError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    target_version = base_version
    if res.mutated:
        target_version = await repo.add_version(
            project=project,
            parent_version=base_version,
            user_prompt=body.query,
            spec=res.spec,
            change_summary=res.change_summary or "Refined architecture",
        )
        project = await repo.get_project(project_id)
        assert project is not None

    workspace = _build_workspace_response(project, target_version)
    return RefineResponse(
        mutated=res.mutated,
        answer=res.answer,
        project=workspace.project,
        version=workspace.version,
        versions=workspace.versions,
        artifacts=workspace.artifacts,
    )


@router.post("/projects/{project_id}/refine/stream")
async def refine_project_stream(
    project_id: uuid.UUID,
    body: RefineRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> StreamingResponse:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    base_version = (
        next((v for v in project.versions if v.version_num == body.base_version_num), None)
        if body.base_version_num is not None
        else project.versions[-1]
    )
    if base_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Base version not found")

    base_version_id = base_version.id
    current_spec = ArchitectureSpec.model_validate(base_version.arch_spec)
    original_req = base_version.requirements or base_version.user_prompt
    pipeline = _get_pipeline(request)
    session_factory = request.app.state.session_factory
    queue: asyncio.Queue[str | None] = asyncio.Queue()

    async def on_event(event: dict[str, Any]) -> None:
        await queue.put(f"data: {json.dumps(event)}\n\n")

    async def worker() -> None:
        try:
            res = await pipeline.refine(
                current_spec,
                body.query,
                original_requirements=original_req,
                model=body.model,
                on_event=on_event,
            )
            if res.mutated and body.propose:
                diff = compute_spec_diff(current_spec, res.spec)
                proposal = ProposalOut(
                    base_version_num=base_version.version_num,
                    user_prompt=body.query,
                    change_summary=res.change_summary or "Proposed refinement",
                    answer=res.answer,
                    diff=diff,
                    proposed_spec=res.spec.model_dump(),
                    artifacts=compile_all(res.spec, highlight=diff),
                )
                await on_event(
                    make_stream_event(
                        "complete",
                        stage="refine",
                        attempt=1,
                        data={"mutated": True, "proposal": proposal.model_dump(mode="json")},
                    )
                )
                return

            async with session_factory() as worker_session:
                worker_repo = ProjectRepository(worker_session)
                loaded_project = await worker_repo.get_project(project_id)
                assert loaded_project is not None
                target_version = next(
                    v for v in loaded_project.versions if v.id == base_version_id
                )
                if res.mutated:
                    target_version = await worker_repo.add_version(
                        project=loaded_project,
                        parent_version=target_version,
                        user_prompt=body.query,
                        spec=res.spec,
                        change_summary=res.change_summary or "Refined architecture",
                    )
                    loaded_project = await worker_repo.get_project(project_id)
                    assert loaded_project is not None
                workspace = _build_workspace_response(loaded_project, target_version)

            payload = RefineResponse(
                mutated=res.mutated,
                answer=res.answer,
                project=workspace.project,
                version=workspace.version,
                versions=workspace.versions,
                artifacts=workspace.artifacts,
            )
            await on_event(
                make_stream_event(
                    "complete",
                    stage="refine",
                    attempt=1,
                    data=payload.model_dump(mode="json"),
                )
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            await on_event(
                make_stream_event(
                    "error",
                    stage="refine",
                    attempt=1,
                    message=str(exc),
                )
            )
        finally:
            await queue.put(None)

    return _sse_stream_with_disconnect(request, queue, worker())


@router.post("/projects/{project_id}/plan-scale", response_model=ScalePlanResponse)
async def plan_project_scale(
    project_id: uuid.UUID,
    body: ScalePlanRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> ScalePlanResponse:
    if body.multiplier is None and body.target_dau is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Provide either 'multiplier' (e.g. 10 or 100) or 'target_dau'.",
        )

    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    base_version = (
        next((v for v in project.versions if v.version_num == body.base_version_num), None)
        if body.base_version_num is not None
        else project.versions[-1]
    )
    if base_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Base version not found")

    current_spec = ArchitectureSpec.model_validate(base_version.arch_spec)
    target_dau = (
        body.target_dau
        if body.target_dau is not None
        else current_spec.scale_metrics.dau * int(body.multiplier or 10)
    )
    label = f"{body.multiplier}x" if body.multiplier is not None else f"{target_dau:,} DAU"

    pipeline = _get_pipeline(request)
    try:
        res = await pipeline.plan_for_scale(
            current_spec,
            target_dau=target_dau,
            label=label,
            model=body.model,
        )
    except OllamaUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except PipelineError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    new_version = await repo.add_version(
        project=project,
        parent_version=base_version,
        user_prompt=f"Plan for scale: {label}",
        spec=res.spec,
        change_summary=res.change_summary,
    )
    reloaded = await repo.get_project(project_id)
    assert reloaded is not None
    workspace = _build_workspace_response(reloaded, new_version)
    return ScalePlanResponse(
        mutated=True,
        answer=res.answer,
        bottleneck=res.bottleneck,
        added_or_changed=res.added_or_changed,
        project=workspace.project,
        version=workspace.version,
        versions=workspace.versions,
        artifacts=workspace.artifacts,
    )


@router.post("/projects/{project_id}/plan-scale/stream")
async def plan_project_scale_stream(
    project_id: uuid.UUID,
    body: ScalePlanRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> StreamingResponse:
    if body.multiplier is None and body.target_dau is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Provide either 'multiplier' (e.g. 10 or 100) or 'target_dau'.",
        )

    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    base_version = (
        next((v for v in project.versions if v.version_num == body.base_version_num), None)
        if body.base_version_num is not None
        else project.versions[-1]
    )
    if base_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Base version not found")

    base_version_id = base_version.id
    current_spec = ArchitectureSpec.model_validate(base_version.arch_spec)
    target_dau = (
        body.target_dau
        if body.target_dau is not None
        else current_spec.scale_metrics.dau * int(body.multiplier or 10)
    )
    label = f"{body.multiplier}x" if body.multiplier is not None else f"{target_dau:,} DAU"

    pipeline = _get_pipeline(request)
    session_factory = request.app.state.session_factory
    queue: asyncio.Queue[str | None] = asyncio.Queue()

    async def on_event(event: dict[str, Any]) -> None:
        await queue.put(f"data: {json.dumps(event)}\n\n")

    async def worker() -> None:
        try:
            res = await pipeline.plan_for_scale(
                current_spec,
                target_dau=target_dau,
                label=label,
                model=body.model,
                on_event=on_event,
            )
            if body.propose:
                diff = compute_spec_diff(current_spec, res.spec)
                proposal = ProposalOut(
                    base_version_num=base_version.version_num,
                    user_prompt=f"Plan for scale: {label}",
                    change_summary=res.change_summary,
                    answer=res.answer,
                    bottleneck=res.bottleneck,
                    added_or_changed=res.added_or_changed,
                    diff=diff,
                    proposed_spec=res.spec.model_dump(),
                    artifacts=compile_all(res.spec, highlight=diff),
                )
                await on_event(
                    make_stream_event(
                        "complete",
                        stage="scale_plan",
                        attempt=1,
                        data={"mutated": True, "proposal": proposal.model_dump(mode="json")},
                    )
                )
                return

            async with session_factory() as worker_session:
                worker_repo = ProjectRepository(worker_session)
                loaded_project = await worker_repo.get_project(project_id)
                assert loaded_project is not None
                parent_v = next(v for v in loaded_project.versions if v.id == base_version_id)
                new_version = await worker_repo.add_version(
                    project=loaded_project,
                    parent_version=parent_v,
                    user_prompt=f"Plan for scale: {label}",
                    spec=res.spec,
                    change_summary=res.change_summary,
                )
                loaded_project = await worker_repo.get_project(project_id)
                assert loaded_project is not None
                workspace = _build_workspace_response(loaded_project, new_version)

            payload = ScalePlanResponse(
                mutated=True,
                answer=res.answer,
                bottleneck=res.bottleneck,
                added_or_changed=res.added_or_changed,
                project=workspace.project,
                version=workspace.version,
                versions=workspace.versions,
                artifacts=workspace.artifacts,
            )
            await on_event(
                make_stream_event(
                    "complete",
                    stage="scale_plan",
                    attempt=1,
                    data=payload.model_dump(mode="json"),
                )
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            await on_event(
                make_stream_event(
                    "error",
                    stage="scale_plan",
                    attempt=1,
                    message=str(exc),
                )
            )
        finally:
            await queue.put(None)

    return _sse_stream_with_disconnect(request, queue, worker())


@router.post("/projects/{project_id}/accept-proposal", response_model=ProjectWorkspaceResponse)
async def accept_proposal(
    project_id: uuid.UUID,
    body: AcceptProposalRequest,
    session: AsyncSession = Depends(get_db_session),
) -> ProjectWorkspaceResponse:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    base_version = (
        next((v for v in project.versions if v.version_num == body.base_version_num), None)
        if body.base_version_num is not None
        else project.versions[-1]
    )
    if base_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Base version not found")

    try:
        parsed_spec = ArchitectureSpec.model_validate(body.spec)
        validate_architecture_spec(parsed_spec)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    new_version = await repo.add_version(
        project=project,
        parent_version=base_version,
        user_prompt=body.user_prompt,
        spec=parsed_spec,
        change_summary=body.change_summary,
    )
    reloaded = await repo.get_project(project_id)
    assert reloaded is not None
    return _build_workspace_response(reloaded, new_version)


@router.post("/projects/{project_id}/direct-edit", response_model=ProjectWorkspaceResponse)
async def direct_edit_project(
    project_id: uuid.UUID,
    body: DirectEditRequest,
    session: AsyncSession = Depends(get_db_session),
) -> ProjectWorkspaceResponse:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    base_version = (
        next((v for v in project.versions if v.version_num == body.base_version_num), None)
        if body.base_version_num is not None
        else project.versions[-1]
    )
    if base_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Base version not found")

    current_spec = ArchitectureSpec.model_validate(base_version.arch_spec)
    try:
        if body.operations is not None:
            updated_spec = apply_mutations(current_spec, body.operations)
            summary = body.operations.change_summary
        elif body.spec is not None:
            updated_spec = ArchitectureSpec.model_validate(body.spec)
            summary = body.change_summary
        else:
            raise ValueError("Provide either 'operations' or 'spec'")
        validate_architecture_spec(updated_spec)
    except (MutationError, SpecValidationError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    new_version = await repo.add_version(
        project=project,
        parent_version=base_version,
        user_prompt=f"Direct edit: {summary}",
        spec=updated_spec,
        change_summary=summary,
    )
    reloaded = await repo.get_project(project_id)
    assert reloaded is not None
    return _build_workspace_response(reloaded, new_version)


@router.post("/projects/{project_id}/restore", response_model=ProjectWorkspaceResponse)
async def restore_project_version(
    project_id: uuid.UUID,
    body: RestoreVersionRequest,
    session: AsyncSession = Depends(get_db_session),
) -> ProjectWorkspaceResponse:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    target_v = next((v for v in project.versions if v.version_num == body.version_num), None)
    if target_v is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Version not found")

    restored_spec = ArchitectureSpec.model_validate(target_v.arch_spec)
    new_version = await repo.add_version(
        project=project,
        parent_version=target_v,
        user_prompt=f"Restored v{target_v.version_num}",
        spec=restored_spec,
        change_summary=f"Restored from v{target_v.version_num}",
    )
    reloaded = await repo.get_project(project_id)
    assert reloaded is not None
    return _build_workspace_response(reloaded, new_version)


@router.get("/projects/{project_id}/diff", response_model=VersionDiffResponse)
async def diff_project_versions(
    project_id: uuid.UUID,
    from_v: int,
    to_v: int,
    session: AsyncSession = Depends(get_db_session),
) -> VersionDiffResponse:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    v_from = next((v for v in project.versions if v.version_num == from_v), None)
    v_to = next((v for v in project.versions if v.version_num == to_v), None)
    if v_from is None or v_to is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Version not found")

    diff = compute_spec_diff(
        ArchitectureSpec.model_validate(v_from.arch_spec),
        ArchitectureSpec.model_validate(v_to.arch_spec),
    )
    return VersionDiffResponse(from_version=from_v, to_version=to_v, diff=diff)


@router.post("/mermaid/repair", response_model=MermaidRepairResponse)
async def repair_mermaid(body: MermaidRepairRequest, request: Request) -> MermaidRepairResponse:
    pipeline = _get_pipeline(request)
    try:
        repaired = await pipeline.repair_mermaid(body.code, body.error, model=body.model)
    except OllamaUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except PipelineError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    return MermaidRepairResponse(repaired_code=repaired)


@router.post("/projects/{project_id}/assumptions", response_model=ProjectWorkspaceResponse)
async def update_assumptions(
    project_id: uuid.UUID,
    body: UpdateAssumptionsRequest,
    session: AsyncSession = Depends(get_db_session),
) -> ProjectWorkspaceResponse:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    base_version = (
        next((v for v in project.versions if v.version_num == body.base_version_num), None)
        if body.base_version_num is not None
        else project.versions[-1]
    )
    if base_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Base version not found")

    current_spec = ArchitectureSpec.model_validate(base_version.arch_spec)
    updated_spec = recalculate_spec_assumptions(
        current_spec,
        dau=body.dau,
        operations=body.operations,
        retention_years=body.retention_years,
        p99_latency_ms=body.p99_latency_ms,
        availability_sla=body.availability_sla,
    )
    new_version = await repo.add_version(
        project=project,
        parent_version=base_version,
        user_prompt="Updated scale assumptions",
        spec=updated_spec,
        change_summary="Recalculated scale from assumptions",
    )
    reloaded = await repo.get_project(project_id)
    assert reloaded is not None
    return _build_workspace_response(reloaded, new_version)


class FilesDiffRequest(BaseModel):
    base_version_num: int | None = None
    spec: dict[str, Any]


@router.get("/projects/{project_id}/files", response_model=CompiledFilesOut)
async def get_project_files(
    project_id: uuid.UUID,
    v: int | None = None,
    session: AsyncSession = Depends(get_db_session),
) -> CompiledFilesOut:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    target_v = (
        next((ver for ver in project.versions if ver.version_num == v), None)
        if v is not None
        else project.versions[-1]
    )
    if target_v is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Version not found")

    prev_v = None
    if target_v.parent_version_id is not None:
        prev_v = next((ver for ver in project.versions if ver.id == target_v.parent_version_id), None)
    if prev_v is None:
        idx = next((i for i, ver in enumerate(project.versions) if ver.id == target_v.id), 0)
        if idx > 0:
            prev_v = project.versions[idx - 1]

    return compile_project_files(
        slug=project.slug,
        version_num=target_v.version_num,
        spec=ArchitectureSpec.model_validate(target_v.arch_spec),
        baseline_spec=ArchitectureSpec.model_validate(prev_v.arch_spec) if prev_v else None,
        compared_to_version_num=prev_v.version_num if prev_v else None,
    )


@router.post("/projects/{project_id}/files/diff", response_model=CompiledFilesOut)
async def diff_proposal_files(
    project_id: uuid.UUID,
    body: FilesDiffRequest,
    session: AsyncSession = Depends(get_db_session),
) -> CompiledFilesOut:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    base_v = (
        next((ver for ver in project.versions if ver.version_num == body.base_version_num), None)
        if body.base_version_num is not None
        else project.versions[-1]
    )
    if base_v is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Base version not found")

    try:
        proposed = ArchitectureSpec.model_validate(body.spec)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    return compile_project_files(
        slug=project.slug,
        version_num=base_v.version_num,
        spec=proposed,
        baseline_spec=ArchitectureSpec.model_validate(base_v.arch_spec),
        compared_to_version_num=base_v.version_num,
    )


@router.get("/projects/{project_id}/files.zip")
async def download_project_files_zip(
    project_id: uuid.UUID,
    v: int | None = None,
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    repo = ProjectRepository(session)
    project = await repo.get_project(project_id)
    if project is None or not project.versions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    target_v = (
        next((ver for ver in project.versions if ver.version_num == v), None)
        if v is not None
        else project.versions[-1]
    )
    if target_v is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Version not found")

    zip_bytes = build_files_zip_bytes(
        slug=project.slug,
        spec=ArchitectureSpec.model_validate(target_v.arch_spec),
    )
    filename = f"{project.slug}-v{target_v.version_num}.zip"
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
