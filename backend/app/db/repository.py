from datetime import datetime, timezone
import re
import uuid
from typing import Any

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.models import AgentEvent, AgentRun, Project, SpecVersion
from app.schemas.spec import ArchitectureSpec


def _slugify(title: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-") or "arch-project"
    return f"{base[:64]}-{uuid.uuid4().hex[:6]}"


def _derive_placeholder_title(prompt: str) -> str:
    words = [w for w in re.split(r"\s+", prompt.strip()) if w]
    snippet = " ".join(words[:7]).rstrip(".,;:")
    return (snippet[:80] or "New Architecture").strip()


class ProjectRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create_project_with_version(
        self,
        *,
        user_prompt: str,
        spec: ArchitectureSpec,
        change_summary: str = "Initial architecture",
    ) -> tuple[Project, SpecVersion]:
        project = Project(title=spec.title, slug=_slugify(spec.title), status="ready")
        self.session.add(project)
        await self.session.flush()

        version = SpecVersion(
            project_id=project.id,
            version_num=1,
            parent_version_id=None,
            user_prompt=user_prompt,
            requirements=user_prompt,
            scale_metrics=spec.scale_metrics.model_dump(),
            arch_spec=spec.model_dump(),
            change_summary=change_summary,
        )
        self.session.add(version)
        await self.session.commit()
        await self.session.refresh(project)
        await self.session.refresh(version)
        return project, version

    async def create_queued_project_and_run(
        self,
        *,
        user_prompt: str,
        kind: str = "generate",
        request_payload: dict[str, Any] | None = None,
    ) -> tuple[Project, AgentRun]:
        title = _derive_placeholder_title(user_prompt)
        project = Project(title=title, slug=_slugify(title), status="queued")
        self.session.add(project)
        await self.session.flush()

        run = AgentRun(
            project_id=project.id,
            kind=kind,
            status="queued",
            user_prompt=user_prompt,
            request_payload=request_payload or {},
            progress=0,
        )
        self.session.add(run)
        await self.session.commit()
        await self.session.refresh(project)
        await self.session.refresh(run)
        return project, run

    async def create_run_for_project(
        self,
        *,
        project: Project,
        kind: str,
        user_prompt: str,
        request_payload: dict[str, Any] | None = None,
    ) -> AgentRun:
        run = AgentRun(
            project_id=project.id,
            kind=kind,
            status="queued",
            user_prompt=user_prompt,
            request_payload=request_payload or {},
            progress=0,
        )
        if kind in ("generate", "regenerate"):
            project.status = "queued"
        self.session.add(run)
        await self.session.commit()
        await self.session.refresh(run)
        await self.session.refresh(project)
        return run

    async def list_projects(self) -> list[Project]:
        stmt = (
            select(Project)
            .options(selectinload(Project.versions), selectinload(Project.runs))
            .order_by(Project.updated_at.desc())
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_project(self, project_id: uuid.UUID) -> Project | None:
        stmt = (
            select(Project)
            .where(Project.id == project_id)
            .options(selectinload(Project.versions), selectinload(Project.runs))
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_version(self, project_id: uuid.UUID, version_num: int) -> SpecVersion | None:
        stmt = select(SpecVersion).where(
            SpecVersion.project_id == project_id,
            SpecVersion.version_num == version_num,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def add_version(
        self,
        *,
        project: Project,
        parent_version: SpecVersion | None,
        user_prompt: str,
        spec: ArchitectureSpec,
        change_summary: str,
        requirements: str | None = None,
    ) -> SpecVersion:
        max_res = await self.session.execute(
            select(func.coalesce(func.max(SpecVersion.version_num), 0)).where(
                SpecVersion.project_id == project.id
            )
        )
        next_num = int(max_res.scalar_one()) + 1
        effective_requirements = (
            requirements.strip()
            if requirements and requirements.strip()
            else (
                (parent_version.requirements or parent_version.user_prompt)
                if parent_version is not None
                else user_prompt
            )
        )
        version = SpecVersion(
            project_id=project.id,
            version_num=next_num,
            parent_version_id=parent_version.id if parent_version is not None else None,
            user_prompt=user_prompt,
            requirements=effective_requirements,
            scale_metrics=spec.scale_metrics.model_dump(),
            arch_spec=spec.model_dump(),
            change_summary=change_summary,
        )
        project.title = spec.title
        project.status = "ready"
        self.session.add(version)
        await self.session.commit()
        await self.session.refresh(version)
        await self.session.refresh(project)
        return version

    async def rename_project(self, project: Project, title: str) -> Project:
        project.title = title.strip()
        await self.session.commit()
        await self.session.refresh(project)
        return project

    async def delete_project(self, project: Project) -> None:
        await self.session.delete(project)
        await self.session.commit()

    async def merge_projects(
        self,
        *,
        target_project: Project,
        source_projects: list[Project],
        new_title: str | None = None,
    ) -> Project:
        """Merge source projects into target_project in one transaction, preserving parent links."""
        target_id = target_project.id
        source_ids = [p.id for p in source_projects]
        all_ids = [target_id, *source_ids]
        res = await self.session.execute(
            select(SpecVersion.id, SpecVersion.arch_spec)
            .where(SpecVersion.project_id.in_(all_ids))
            .order_by(SpecVersion.created_at.asc(), SpecVersion.version_num.asc(), SpecVersion.id.asc())
        )
        ordered = list(res.all())

        for idx, (vid, _) in enumerate(ordered, start=1):
            await self.session.execute(
                update(SpecVersion)
                .where(SpecVersion.id == vid)
                .values(project_id=target_id, version_num=-idx)
            )

        for idx, (vid, _) in enumerate(ordered, start=1):
            await self.session.execute(
                update(SpecVersion).where(SpecVersion.id == vid).values(version_num=idx)
            )

        final_title = target_project.title
        if new_title and new_title.strip():
            final_title = new_title.strip()
        elif ordered:
            latest_title = ordered[-1][1].get("title") if isinstance(ordered[-1][1], dict) else None
            if isinstance(latest_title, str) and latest_title.strip():
                final_title = latest_title.strip()

        await self.session.execute(
            update(Project).where(Project.id == target_id).values(title=final_title)
        )
        await self.session.execute(delete(Project).where(Project.id.in_(source_ids)))
        await self.session.commit()
        self.session.expire_all()

        loaded = await self.get_project(target_id)
        assert loaded is not None
        return loaded

    async def get_run(self, run_id: uuid.UUID) -> AgentRun | None:
        stmt = (
            select(AgentRun)
            .where(AgentRun.id == run_id)
            .options(selectinload(AgentRun.events))
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_run_events(self, run_id: uuid.UUID, after_id: int = 0) -> list[AgentEvent]:
        stmt = (
            select(AgentEvent)
            .where(AgentEvent.run_id == run_id, AgentEvent.id > after_id)
            .order_by(AgentEvent.id.asc())
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def append_run_event(
        self,
        *,
        run_id: uuid.UUID,
        event_type: str,
        stage: str,
        agent: str | None,
        attempt: int,
        payload: dict[str, Any],
    ) -> AgentEvent:
        evt = AgentEvent(
            run_id=run_id,
            event_type=event_type,
            stage=stage,
            agent=agent,
            attempt=attempt,
            payload=payload,
        )
        self.session.add(evt)
        await self.session.commit()
        await self.session.refresh(evt)
        return evt

    async def append_run_events_batch(
        self,
        run_id: uuid.UUID,
        events: list[dict[str, Any]],
    ) -> list[AgentEvent]:
        if not events:
            return []
        rows = [
            AgentEvent(
                run_id=run_id,
                event_type=str(ev.get("type") or "log"),
                stage=str(ev.get("stage") or "system"),
                agent=ev.get("agent"),
                attempt=int(ev.get("attempt") or 1),
                payload=ev,
            )
            for ev in events
        ]
        self.session.add_all(rows)
        await self.session.commit()
        for r in rows:
            await self.session.refresh(r)
        return rows

    async def mark_unfinished_runs_interrupted(self) -> int:
        now = datetime.now(timezone.utc)
        res = await self.session.execute(
            select(AgentRun).where(AgentRun.status.in_(("queued", "generating")))
        )
        unfinished = list(res.scalars().all())
        if not unfinished:
            return 0
        for run in unfinished:
            run.status = "interrupted"
            run.failed_agent = run.current_agent or run.failed_agent or "requirements_analyst"
            run.error_message = "Run interrupted by server restart. Click Retry to resume."
            run.finished_at = now
            proj = await self.session.get(Project, run.project_id)
            if proj and proj.status in ("queued", "generating"):
                proj.status = "interrupted"
        await self.session.commit()
        return len(unfinished)
