import asyncio
from collections.abc import AsyncIterator
from datetime import datetime, timezone
import json
from typing import Any
import uuid

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.agents.base import make_stream_event
from app.agents.orchestrator import ArchOrchestrator, OrchestratorError
from app.compilers import compile_all
from app.config import Settings
from app.db.models import AgentEvent, AgentRun, Project
from app.db.repository import ProjectRepository
from app.llm.ollama_client import OllamaClient
from app.schemas.diff import compute_spec_diff
from app.schemas.spec import ArchitectureSpec, ScaleMetrics, UserGivenScale

_STAGE_PROGRESS: dict[str, int] = {
    "scope": 15,
    "operations": 30,
    "hld": 45,
    "erd": 60,
    "lld": 72,
    "api": 84,
    "narrative": 92,
    "review": 96,
    "compiling": 100,
    "refine": 90,
    "scale_plan": 90,
}


class RunManager:
    """Persistent in-process background runner executing one run at a time with DB event logs and SSE replay."""

    def __init__(
        self,
        *,
        session_factory: async_sessionmaker[AsyncSession],
        settings: Settings,
        workspace_builder: Any,
    ) -> None:
        self.session_factory = session_factory
        self.settings = settings
        self.workspace_builder = workspace_builder
        self._queue: asyncio.Queue[uuid.UUID] = asyncio.Queue()
        self._worker_task: asyncio.Task[None] | None = None
        self._active_run_id: uuid.UUID | None = None
        self._active_task: asyncio.Task[None] | None = None
        self._cancelled_ids: set[uuid.UUID] = set()
        self._subscribers: dict[uuid.UUID, set[asyncio.Queue[dict[str, Any] | None]]] = {}

    async def start(self) -> None:
        async with self.session_factory() as session:
            repo = ProjectRepository(session)
            await repo.mark_unfinished_runs_interrupted()
        self._worker_task = asyncio.create_task(self._worker_loop(), name="archagent-run-worker")

    async def stop(self) -> None:
        if self._active_task is not None and not self._active_task.done():
            self._active_task.cancel()
        if self._worker_task is not None and not self._worker_task.done():
            self._worker_task.cancel()
            try:
                await self._worker_task
            except asyncio.CancelledError:
                pass

    async def enqueue(self, run_id: uuid.UUID) -> None:
        self._cancelled_ids.discard(run_id)
        await self._queue.put(run_id)

    async def cancel_run(self, run_id: uuid.UUID) -> bool:
        """Cancel a queued or actively generating run; returns False if already terminal."""
        self._cancelled_ids.add(run_id)
        now = datetime.now(timezone.utc)

        if self._active_run_id == run_id and self._active_task is not None and not self._active_task.done():
            self._active_task.cancel()
            return True

        async with self.session_factory() as session:
            run = await session.get(AgentRun, run_id)
            if run is None or run.status not in ("queued", "generating"):
                return False
            run.status = "cancelled"
            run.finished_at = now
            proj = await session.get(Project, run.project_id)
            if proj and proj.status in ("queued", "generating"):
                proj.status = "ready" if proj.versions else "cancelled"
            await session.commit()

        evt = await self._persist_event(
            run_id,
            make_stream_event(
                "error",
                stage=run.current_agent or "system",
                agent=run.current_agent,
                attempt=1,
                message="Run cancelled by user.",
                cancelled=True,
            ),
        )
        await self._broadcast(run_id, evt)
        await self._close_subscribers(run_id)
        return True

    async def retry_run(self, run_id: uuid.UUID) -> AgentRun | None:
        """Reset a failed/interrupted/cancelled run while keeping checkpoint_state and re-enqueue it."""
        async with self.session_factory() as session:
            run = await session.get(AgentRun, run_id)
            if run is None:
                return None
            if run.status not in ("failed", "interrupted", "cancelled"):
                return run
            run.status = "queued"
            run.error_message = None
            run.finished_at = None
            proj = await session.get(Project, run.project_id)
            if proj and run.kind in ("generate", "regenerate"):
                proj.status = "queued"
            await session.commit()
            await session.refresh(run)

        await self.enqueue(run_id)
        return run

    async def subscribe_and_replay(
        self, run_id: uuid.UUID, after_id: int = 0
    ) -> AsyncIterator[str]:
        """Yield persisted events after `after_id`, then continue live if run is still active."""
        sub_q: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()
        self._subscribers.setdefault(run_id, set()).add(sub_q)
        last_sent_id = after_id
        terminal = False

        try:
            async with self.session_factory() as session:
                repo = ProjectRepository(session)
                run = await repo.get_run(run_id)
                if run is None:
                    return
                history = await repo.get_run_events(run_id, after_id=after_id)
                for ev in history:
                    payload = self._serialize_db_event(ev)
                    last_sent_id = max(last_sent_id, ev.id)
                    yield f"id: {ev.id}\ndata: {json.dumps(payload)}\n\n"
                terminal = run.status in ("ready", "failed", "cancelled", "interrupted")

            if terminal:
                return

            while True:
                item = await sub_q.get()
                if item is None:
                    break
                ev_id = int(item.get("id") or 0)
                if ev_id and ev_id <= last_sent_id:
                    continue
                if ev_id:
                    last_sent_id = ev_id
                yield f"id: {ev_id}\ndata: {json.dumps(item)}\n\n"
                if item.get("type") in ("complete", "error"):
                    break
        finally:
            subs = self._subscribers.get(run_id)
            if subs is not None:
                subs.discard(sub_q)
                if not subs:
                    self._subscribers.pop(run_id, None)

    @staticmethod
    def _serialize_db_event(ev: AgentEvent) -> dict[str, Any]:
        payload = dict(ev.payload or {})
        payload.setdefault("id", ev.id)
        payload.setdefault("type", ev.event_type)
        payload.setdefault("stage", ev.stage)
        if ev.agent is not None:
            payload.setdefault("agent", ev.agent)
        payload.setdefault("attempt", ev.attempt)
        return payload

    async def _persist_event(self, run_id: uuid.UUID, event: dict[str, Any]) -> dict[str, Any]:
        async with self.session_factory() as session:
            repo = ProjectRepository(session)
            saved = await repo.append_run_event(
                run_id=run_id,
                event_type=str(event.get("type") or "log"),
                stage=str(event.get("stage") or "system"),
                agent=event.get("agent"),
                attempt=int(event.get("attempt") or 1),
                payload=event,
            )
            run = await session.get(AgentRun, run_id)
            if run is not None:
                etype = event.get("type")
                stage = str(event.get("stage") or "")
                agent = event.get("agent")
                if etype == "stage_start":
                    run.current_agent = str(agent or stage or run.current_agent)
                elif etype == "stage_done":
                    run.progress = max(run.progress, _STAGE_PROGRESS.get(stage, run.progress))
                await session.commit()

            out = dict(event)
            out["id"] = saved.id
            return out

    async def _broadcast(self, run_id: uuid.UUID, event: dict[str, Any]) -> None:
        for q in list(self._subscribers.get(run_id, set())):
            await q.put(event)

    async def _close_subscribers(self, run_id: uuid.UUID) -> None:
        for q in list(self._subscribers.get(run_id, set())):
            await q.put(None)

    async def _worker_loop(self) -> None:
        while True:
            run_id = await self._queue.get()
            try:
                if run_id in self._cancelled_ids:
                    continue
                self._active_run_id = run_id
                self._active_task = asyncio.create_task(self._execute_run(run_id))
                try:
                    await self._active_task
                except asyncio.CancelledError:
                    pass
                finally:
                    self._active_task = None
                    self._active_run_id = None
            finally:
                self._queue.task_done()

    async def _execute_run(self, run_id: uuid.UUID) -> None:
        async with self.session_factory() as session:
            run = await session.get(AgentRun, run_id)
            if run is None or run.status in ("cancelled", "ready"):
                return
            project = await session.get(Project, run.project_id)
            if project is None:
                return
            run.status = "generating"
            run.started_at = run.started_at or datetime.now(timezone.utc)
            run.error_message = None
            if run.kind in ("generate", "regenerate"):
                project.status = "generating"
            await session.commit()
            kind = run.kind
            project_id = run.project_id
            user_prompt = run.user_prompt
            req = dict(run.request_payload or {})
            ckpt = dict(run.checkpoint_state or {})

        client = OllamaClient(self.settings)
        orchestrator = ArchOrchestrator(client=client, settings=self.settings)

        async def on_event(evt: dict[str, Any]) -> None:
            saved_evt = await self._persist_event(run_id, evt)
            await self._broadcast(run_id, saved_evt)

        async def on_checkpoint(new_ckpt: dict[str, Any]) -> None:
            async with self.session_factory() as ck_session:
                r = await ck_session.get(AgentRun, run_id)
                if r is not None:
                    r.checkpoint_state = new_ckpt
                    await ck_session.commit()

        try:
            scale_overrides = None
            raw_scale = req.get("scale_overrides")
            if isinstance(raw_scale, dict) and raw_scale:
                scale_overrides = (
                    ScaleMetrics.model_validate(raw_scale)
                    if "avg_rps" in raw_scale
                    else UserGivenScale.model_validate(raw_scale)
                )
            model = req.get("model")
            agent_models = req.get("agent_models")

            result_payload: dict[str, Any] = {}

            if kind in ("generate", "regenerate"):
                gen = await orchestrator.generate(
                    user_prompt,
                    scale_overrides=scale_overrides,
                    model=model,
                    agent_models=agent_models,
                    on_event=on_event,
                    checkpoint=ckpt,
                    on_checkpoint=on_checkpoint,
                )
                await on_event(
                    make_stream_event(
                        "stage_start",
                        stage="compiling",
                        agent="compiler",
                        attempt=1,
                        message="Compiling Mermaid diagrams, SQL DDL, OpenAPI spec, and docs...",
                    )
                )
                async with self.session_factory() as w_session:
                    repo = ProjectRepository(w_session)
                    proj = await repo.get_project(project_id)
                    assert proj is not None
                    if kind == "generate" and not proj.versions:
                        parent = None
                        ver = await repo.add_version(
                            project=proj,
                            parent_version=parent,
                            user_prompt=user_prompt,
                            spec=gen.spec,
                            change_summary="Initial architecture",
                            requirements=user_prompt,
                        )
                    else:
                        base_num = req.get("base_version_num")
                        parent_v = (
                            next((v for v in proj.versions if v.version_num == base_num), None)
                            if base_num is not None
                            else (proj.versions[-1] if proj.versions else None)
                        )
                        ver = await repo.add_version(
                            project=proj,
                            parent_version=parent_v,
                            user_prompt=user_prompt,
                            spec=gen.spec,
                            change_summary="Regenerated architecture" if kind == "regenerate" else "Initial architecture",
                            requirements=user_prompt,
                        )
                    reloaded = await repo.get_project(project_id)
                    assert reloaded is not None
                    result_payload = self.workspace_builder(reloaded, ver).model_dump(mode="json")

                await on_event(
                    make_stream_event(
                        "stage_done",
                        stage="compiling",
                        agent="compiler",
                        attempt=1,
                        duration_ms=0,
                        prompt_tokens=0,
                        output_tokens=0,
                    )
                )

            elif kind == "refine":
                async with self.session_factory() as w_session:
                    repo = ProjectRepository(w_session)
                    proj = await repo.get_project(project_id)
                    assert proj is not None and proj.versions
                    base_num = req.get("base_version_num")
                    base_v = (
                        next((v for v in proj.versions if v.version_num == base_num), None)
                        if base_num is not None
                        else proj.versions[-1]
                    )
                    assert base_v is not None
                    base_spec = ArchitectureSpec.model_validate(base_v.arch_spec)
                    base_v_num = base_v.version_num
                    original_req = base_v.requirements or base_v.user_prompt

                ref_res = await orchestrator.refine(
                    base_spec,
                    user_prompt,
                    original_requirements=original_req,
                    model=model,
                    agent_models=agent_models,
                    on_event=on_event,
                )
                propose = bool(req.get("propose", True))
                if ref_res.mutated and propose:
                    diff = compute_spec_diff(base_spec, ref_res.spec)
                    result_payload = {
                        "mutated": True,
                        "proposal": {
                            "base_version_num": base_v_num,
                            "user_prompt": user_prompt,
                            "change_summary": ref_res.change_summary or "Proposed change",
                            "answer": ref_res.answer,
                            "plan_steps": ref_res.plan_steps,
                            "affected_agents": ref_res.affected_agents,
                            "diff": diff.model_dump(mode="json"),
                            "proposed_spec": ref_res.spec.model_dump(mode="json"),
                            "artifacts": compile_all(ref_res.spec, highlight=diff).model_dump(mode="json"),
                        },
                    }
                else:
                    async with self.session_factory() as w_session:
                        repo = ProjectRepository(w_session)
                        proj = await repo.get_project(project_id)
                        assert proj is not None
                        target_v = next(v for v in proj.versions if v.version_num == base_v_num)
                        if ref_res.mutated:
                            target_v = await repo.add_version(
                                project=proj,
                                parent_version=target_v,
                                user_prompt=user_prompt,
                                spec=ref_res.spec,
                                change_summary=ref_res.change_summary or "Refined architecture",
                            )
                            proj = await repo.get_project(project_id)
                            assert proj is not None
                        ws = self.workspace_builder(proj, target_v).model_dump(mode="json")
                        ws["mutated"] = ref_res.mutated
                        ws["answer"] = ref_res.answer
                        result_payload = ws

            elif kind == "plan_scale":
                async with self.session_factory() as w_session:
                    repo = ProjectRepository(w_session)
                    proj = await repo.get_project(project_id)
                    assert proj is not None and proj.versions
                    base_num = req.get("base_version_num")
                    base_v = (
                        next((v for v in proj.versions if v.version_num == base_num), None)
                        if base_num is not None
                        else proj.versions[-1]
                    )
                    assert base_v is not None
                    base_spec = ArchitectureSpec.model_validate(base_v.arch_spec)
                    base_v_num = base_v.version_num

                mult = req.get("multiplier")
                t_dau = req.get("target_dau")
                target_dau = int(t_dau) if t_dau is not None else base_spec.scale_metrics.dau * int(mult or 10)
                label = f"{mult}x" if mult is not None else f"{target_dau:,} DAU"

                sp_res = await orchestrator.plan_for_scale(
                    base_spec,
                    target_dau=target_dau,
                    label=label,
                    model=model,
                    agent_models=agent_models,
                    on_event=on_event,
                )
                propose = bool(req.get("propose", True))
                if propose:
                    diff = compute_spec_diff(base_spec, sp_res.spec)
                    result_payload = {
                        "mutated": True,
                        "proposal": {
                            "base_version_num": base_v_num,
                            "user_prompt": f"Plan for scale: {label}",
                            "change_summary": sp_res.change_summary,
                            "answer": sp_res.answer,
                            "bottleneck": sp_res.bottleneck,
                            "added_or_changed": sp_res.added_or_changed,
                            "diff": diff.model_dump(mode="json"),
                            "proposed_spec": sp_res.spec.model_dump(mode="json"),
                            "artifacts": compile_all(sp_res.spec, highlight=diff).model_dump(mode="json"),
                        },
                    }
                else:
                    async with self.session_factory() as w_session:
                        repo = ProjectRepository(w_session)
                        proj = await repo.get_project(project_id)
                        assert proj is not None
                        parent_v = next(v for v in proj.versions if v.version_num == base_v_num)
                        ver = await repo.add_version(
                            project=proj,
                            parent_version=parent_v,
                            user_prompt=f"Plan for scale: {label}",
                            spec=sp_res.spec,
                            change_summary=sp_res.change_summary,
                        )
                        proj = await repo.get_project(project_id)
                        assert proj is not None
                        ws = self.workspace_builder(proj, ver).model_dump(mode="json")
                        ws["mutated"] = True
                        ws["answer"] = sp_res.answer
                        ws["bottleneck"] = sp_res.bottleneck
                        ws["added_or_changed"] = sp_res.added_or_changed
                        result_payload = ws

            await on_event(
                make_stream_event(
                    "complete",
                    stage="compiling" if kind in ("generate", "regenerate") else kind,
                    attempt=1,
                    data=result_payload,
                )
            )

            async with self.session_factory() as f_session:
                run_row = await f_session.get(AgentRun, run_id)
                if run_row is not None:
                    run_row.status = "ready"
                    run_row.progress = 100
                    run_row.result_data = result_payload
                    run_row.finished_at = datetime.now(timezone.utc)
                proj_row = await f_session.get(Project, project_id)
                if proj_row is not None:
                    proj_row.status = "ready"
                await f_session.commit()

            await self._close_subscribers(run_id)

        except asyncio.CancelledError:
            async with self.session_factory() as c_session:
                run_row = await c_session.get(AgentRun, run_id)
                failed_ag = run_row.current_agent if run_row else None
                if run_row is not None:
                    run_row.status = "cancelled"
                    run_row.failed_agent = failed_ag
                    run_row.error_message = "Run cancelled by user."
                    run_row.finished_at = datetime.now(timezone.utc)
                proj_row = await c_session.get(Project, project_id)
                if proj_row is not None and proj_row.status in ("queued", "generating"):
                    loaded = await ProjectRepository(c_session).get_project(project_id)
                    proj_row.status = "ready" if (loaded and loaded.versions) else "cancelled"
                await c_session.commit()

            await on_event(
                make_stream_event(
                    "error",
                    stage=failed_ag or "system",
                    agent=failed_ag,
                    attempt=1,
                    message="Run cancelled by user.",
                    cancelled=True,
                )
            )
            await self._close_subscribers(run_id)
            raise

        except Exception as exc:
            failed_ag = exc.failed_agent if isinstance(exc, OrchestratorError) else None
            async with self.session_factory() as e_session:
                run_row = await e_session.get(AgentRun, run_id)
                if run_row is not None:
                    failed_ag = failed_ag or run_row.current_agent
                    run_row.status = "failed"
                    run_row.failed_agent = failed_ag
                    run_row.error_message = str(exc)
                    run_row.finished_at = datetime.now(timezone.utc)
                proj_row = await e_session.get(Project, project_id)
                if proj_row is not None and proj_row.status in ("queued", "generating", "interrupted"):
                    loaded = await ProjectRepository(e_session).get_project(project_id)
                    proj_row.status = "ready" if (loaded and loaded.versions) else "failed"
                await e_session.commit()

            await on_event(
                make_stream_event(
                    "error",
                    stage=failed_ag or "system",
                    agent=failed_ag,
                    attempt=1,
                    message=str(exc),
                )
            )
            await self._close_subscribers(run_id)
