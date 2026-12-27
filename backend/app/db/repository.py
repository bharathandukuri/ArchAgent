import re
import uuid

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.models import Project, SpecVersion
from app.schemas.spec import ArchitectureSpec


def _slugify(title: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-") or "arch-project"
    return f"{base[:64]}-{uuid.uuid4().hex[:6]}"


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
        project = Project(title=spec.title, slug=_slugify(spec.title))
        self.session.add(project)
        await self.session.flush()

        version = SpecVersion(
            project_id=project.id,
            version_num=1,
            parent_version_id=None,
            user_prompt=user_prompt,
            scale_metrics=spec.scale_metrics.model_dump(),
            arch_spec=spec.model_dump(),
            change_summary=change_summary,
        )
        self.session.add(version)
        await self.session.commit()
        await self.session.refresh(project)
        await self.session.refresh(version)
        return project, version

    async def list_projects(self) -> list[Project]:
        stmt = select(Project).options(selectinload(Project.versions)).order_by(Project.updated_at.desc())
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_project(self, project_id: uuid.UUID) -> Project | None:
        stmt = (
            select(Project)
            .where(Project.id == project_id)
            .options(selectinload(Project.versions))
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
        parent_version: SpecVersion,
        user_prompt: str,
        spec: ArchitectureSpec,
        change_summary: str,
    ) -> SpecVersion:
        max_res = await self.session.execute(
            select(func.coalesce(func.max(SpecVersion.version_num), 0)).where(
                SpecVersion.project_id == project.id
            )
        )
        next_num = int(max_res.scalar_one()) + 1
        version = SpecVersion(
            project_id=project.id,
            version_num=next_num,
            parent_version_id=parent_version.id,
            user_prompt=user_prompt,
            scale_metrics=spec.scale_metrics.model_dump(),
            arch_spec=spec.model_dump(),
            change_summary=change_summary,
        )
        project.title = spec.title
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

        # Phase A: move to temporary negative version numbers to avoid uq_project_version_num collisions
        for idx, (vid, _) in enumerate(ordered, start=1):
            await self.session.execute(
                update(SpecVersion)
                .where(SpecVersion.id == vid)
                .values(project_id=target_id, version_num=-idx)
            )

        # Phase B: assign final 1..N chronological version numbers; parent_version_id UUIDs remain intact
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
