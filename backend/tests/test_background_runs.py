import asyncio
import json

import httpx
import pytest
import respx

from app.main import create_app


def _ndjson(obj: dict) -> httpx.Response:
    text = json.dumps(obj)
    chunks = [
        {"model": "qwen3:4b", "message": {"role": "assistant", "content": text}, "done": False},
        {
            "model": "qwen3:4b",
            "message": {"role": "assistant", "content": ""},
            "done": True,
            "done_reason": "stop",
            "prompt_eval_count": 40,
            "eval_count": 20,
        },
    ]
    return httpx.Response(200, content="\n".join(json.dumps(c) for c in chunks) + "\n")


@pytest.mark.asyncio
@respx.mock
async def test_background_run_lifecycle_replay_and_retry_from_failed_agent(test_settings, sample_spec):
    app = create_app(test_settings)

    scope_payload = {
        "intent": "generate",
        "title": sample_spec.title,
        "summary": sample_spec.summary,
        "user_scale": {"dau": 100_000},
        "workload_needs": [],
        "constraints": [],
    }
    ops_payload = {
        "actors": sample_spec.actors,
        "proposed_dau": 50_000,
        "proposed_dau_reason": "Default",
        "operations": [op.model_dump() for op in sample_spec.operations],
    }

    # Attempt 1 fails permanently inside Data Modeler (hld succeeded and is checkpointed!)
    # Retries on Data Modeler exhaust (1 + 2 = 3 calls fail) -> fails at data_modeler
    # Then retry_run resumes from checkpoint (skips scope, operations, hld!) and finishes!
    calls: list[str] = []
    bad_erd = {"tables": []}
    responses = [
        _ndjson(scope_payload),
        _ndjson(ops_payload),
        _ndjson(sample_spec.hld.model_dump()),
        _ndjson(bad_erd),
        _ndjson(bad_erd),
        _ndjson(bad_erd),
        # On retry after checkpoint: starts straight at data_modeler!
        _ndjson(sample_spec.erd.model_dump()),
        _ndjson(sample_spec.lld.model_dump()),
        _ndjson(sample_spec.api.model_dump()),
        _ndjson({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
        _ndjson({"approved": True, "findings": []}),
    ]

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(json.loads(req.content.decode())["messages"][0]["content"])
        return responses[len(calls) - 1]

    respx.post("http://localhost:11434/api/chat").mock(side_effect=handler)

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            # 1. Enqueue background run -> saves project immediately as queued
            start_resp = await client.post("/api/runs/generate", json={"prompt": "Design a URL shortener"})
            assert start_resp.status_code == 202
            started = start_resp.json()
            assert started["project"]["status"] == "queued"
            run_id = started["run"]["id"]
            pid = started["project"]["id"]

            # Wait for failure on data_modeler
            for _ in range(60):
                detail = (await client.get(f"/api/runs/{run_id}")).json()
                if detail["status"] == "failed":
                    break
                await asyncio.sleep(0.05)

            assert detail["status"] == "failed"
            assert detail["failed_agent"] == "data_modeler"
            assert len(detail["events"]) > 0

            # 2. Retry run from failed agent -> skips scope, operations, hld (only 5 more LLM calls!)
            calls_before_retry = len(calls)
            retry_resp = await client.post(f"/api/runs/{run_id}/retry")
            assert retry_resp.status_code == 200
            assert retry_resp.json()["status"] == "queued"

            for _ in range(60):
                detail = (await client.get(f"/api/runs/{run_id}")).json()
                if detail["status"] == "ready":
                    break
                await asyncio.sleep(0.05)

            assert detail["status"] == "ready"
            assert detail["progress"] == 100
            # Verify early agents were NOT re-invoked (only erd, lld, api, narrative, reviewer = 5 LLM calls)
            assert len(calls) - calls_before_retry == 5

            # 3. Replay stream after event cursor returns remaining events cleanly
            first_ev_id = detail["events"][0]["id"]
            stream_resp = await client.get(f"/api/runs/{run_id}/stream?after_id={first_ev_id}")
            assert stream_resp.status_code == 200
            replayed = [
                json.loads(line.removeprefix("data: "))
                for line in stream_resp.text.splitlines()
                if line.startswith("data: ")
            ]
            assert len(replayed) == len(detail["events"]) - 1
            assert replayed[-1]["type"] == "complete"

            # Project is ready with v1
            ws = (await client.get(f"/api/projects/{pid}")).json()
            assert ws["project"]["status"] == "ready"
            assert ws["version"]["version_num"] == 1


@pytest.mark.asyncio
async def test_unfinished_runs_marked_interrupted_on_server_restart(test_settings):
    app1 = create_app(test_settings)
    async with app1.router.lifespan_context(app1):
        from app.db.repository import ProjectRepository

        async with app1.state.session_factory() as s:
            repo = ProjectRepository(s)
            proj, run = await repo.create_queued_project_and_run(user_prompt="Interrupted app")
            run_id = run.id
            pid = proj.id

    # Simulate server restart by booting new app lifespan on same DB
    app2 = create_app(test_settings)
    async with app2.router.lifespan_context(app2):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app2), base_url="http://testserver"
        ) as client:
            detail = (await client.get(f"/api/runs/{run_id}")).json()
            assert detail["status"] == "interrupted"
            proj_data = (await client.get(f"/api/projects/{pid}")).json()
            assert proj_data["project"]["status"] == "interrupted"


@pytest.mark.asyncio
@respx.mock
async def test_requirements_updated_on_regenerate_and_preserved_across_chat_edits(
    test_settings, sample_spec
):
    import uuid as uuid_lib
    from app.db.repository import ProjectRepository

    app = create_app(test_settings)
    seen_user_prompts: list[str] = []

    scope_v2 = {
        "intent": "generate",
        "title": "Food Delivery Platform",
        "summary": "On-demand food delivery marketplace",
        "user_scale": {"concurrent_users": 300},
        "workload_needs": [],
        "constraints": [],
    }
    ops_payload = {
        "actors": sample_spec.actors,
        "proposed_dau": 50_000,
        "proposed_dau_reason": "Default",
        "operations": [op.model_dump() for op in sample_spec.operations],
    }

    responses = [
        # Regenerate v2 (7 agents + 1 review approve = 8)
        _ndjson(scope_v2),
        _ndjson(ops_payload),
        _ndjson(sample_spec.hld.model_dump()),
        _ndjson(sample_spec.erd.model_dump()),
        _ndjson(sample_spec.lld.model_dump()),
        _ndjson(sample_spec.api.model_dump()),
        _ndjson({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
        _ndjson({"approved": True, "findings": []}),
        # Chat refine v2 -> v3 calling capacity_planner (2 LLM calls)
        _ndjson(
            {
                "mode": "modify",
                "answer": "Updating operations for courier tip tracking.",
                "plan_steps": ["Update Capacity Planner operations"],
                "affected_agents": ["capacity_planner"],
                "mutations": None,
            }
        ),
        _ndjson(ops_payload),
        # Second chat refine v3 -> v4 also calling capacity_planner (2 LLM calls)
        _ndjson(
            {
                "mode": "modify",
                "answer": "Adding scheduled orders operation.",
                "plan_steps": ["Update Capacity Planner operations"],
                "affected_agents": ["capacity_planner"],
                "mutations": None,
            }
        ),
        _ndjson(ops_payload),
    ]

    def handler(req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content.decode())
        seen_user_prompts.append(body["messages"][1]["content"])
        return responses[len(seen_user_prompts) - 1]

    respx.post("http://localhost:11434/api/chat").mock(side_effect=handler)

    v1_req = "OLD URL SHORTENER REQUIREMENTS"
    v2_req = "NEW FOOD DELIVERY REQUIREMENTS FOR 300 CONCURRENT USERS"

    async with app.router.lifespan_context(app):
        async with app.state.session_factory() as s:
            repo = ProjectRepository(s)
            proj, v1 = await repo.create_project_with_version(
                user_prompt=v1_req,
                spec=sample_spec,
            )
            pid = proj.id
            assert v1.requirements == v1_req

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            # Regenerate with new requirements -> creates v2 with requirements = v2_req
            regen = await client.post(
                f"/api/projects/{pid}/runs",
                json={"kind": "regenerate", "prompt": v2_req},
            )
            assert regen.status_code == 202
            regen_run_id = regen.json()["run"]["id"]
            for _ in range(60):
                d = (await client.get(f"/api/runs/{regen_run_id}")).json()
                if d["status"] == "ready":
                    break
                await asyncio.sleep(0.05)
            assert d["status"] == "ready"

            # Chat refine #1 on v2 -> capacity_planner must get v2_req (NOT v1_req!)
            r1 = await client.post(
                f"/api/projects/{pid}/runs",
                json={"kind": "refine", "prompt": "Add courier tip calculation", "propose": False},
            )
            assert r1.status_code == 202
            r1_id = r1.json()["run"]["id"]
            for _ in range(60):
                d1 = (await client.get(f"/api/runs/{r1_id}")).json()
                if d1["status"] == "ready":
                    break
                await asyncio.sleep(0.05)
            assert d1["status"] == "ready"

            # Chat refine #2 on v3 -> requirements must STILL be v2_req (copied forward through v3!)
            r2 = await client.post(
                f"/api/projects/{pid}/runs",
                json={"kind": "refine", "prompt": "Add scheduled orders", "propose": False},
            )
            assert r2.status_code == 202
            r2_id = r2.json()["run"]["id"]
            for _ in range(60):
                d2 = (await client.get(f"/api/runs/{r2_id}")).json()
                if d2["status"] == "ready":
                    break
                await asyncio.sleep(0.05)
            assert d2["status"] == "ready"

        async with app.state.session_factory() as s:
            repo = ProjectRepository(s)
            loaded = await repo.get_project(uuid_lib.UUID(str(pid)))
            assert loaded is not None
            by_num = {v.version_num: v for v in loaded.versions}
            assert by_num[1].requirements == v1_req
            assert by_num[2].requirements == v2_req
            assert by_num[3].requirements == v2_req
            assert by_num[4].requirements == v2_req
            assert by_num[3].user_prompt == "Add courier tip calculation"
            assert by_num[4].user_prompt == "Add scheduled orders"

        # Verify CapacityPlanner in both chat refines received v2_req, never v1_req
        cap_prompt_1 = seen_user_prompts[9]
        cap_prompt_2 = seen_user_prompts[11]
        assert f"Requirements: {v2_req}" in cap_prompt_1
        assert f"Requirements: {v2_req}" in cap_prompt_2
        assert v1_req not in cap_prompt_1
        assert v1_req not in cap_prompt_2


@pytest.mark.asyncio
async def test_broadcast_before_db_persist_and_heartbeat_on_slow_ollama(test_settings):
    import time
    from unittest.mock import patch
    from app.db.repository import ProjectRepository
    from app.llm.ollama_client import OllamaClient

    app = create_app(test_settings)
    seen_events: list[tuple[str, float, dict]] = []

    async with app.router.lifespan_context(app):
        rm = app.state.run_manager
        async with app.state.session_factory() as s:
            proj, run = await ProjectRepository(s).create_queued_project_and_run(
                user_prompt="Slow Ollama test"
            )
            run_id = run.id

        # Simulate DB persistence taking 150ms per batch while subscribing live
        orig_batch = ProjectRepository.append_run_events_batch
        persist_done_times: list[float] = []

        async def slow_batch(self, rid, events):
            await asyncio.sleep(0.15)
            rows = await orig_batch(self, rid, events)
            persist_done_times.append(time.monotonic())
            return rows

        sub_q: asyncio.Queue = asyncio.Queue()
        rm._subscribers.setdefault(run_id, set()).add(sub_q)

        with patch.object(ProjectRepository, "append_run_events_batch", new=slow_batch):
            t_emit = time.monotonic()
            await rm._emit_event(
                run_id,
                {"type": "heartbeat", "stage": "scope", "agent": "requirements_analyst", "attempt": 1, "timestamp": "2026-12-27T00:00:00Z", "phase": "Loading model / reading prompt...", "elapsed_ms": 1100},
            )
            await rm._emit_event(
                run_id,
                {"type": "token", "stage": "scope", "agent": "requirements_analyst", "attempt": 1, "timestamp": "2026-12-27T00:00:01Z", "text": '{"a":1}'},
            )
            await rm._emit_event(
                run_id,
                {"type": "token", "stage": "scope", "agent": "requirements_analyst", "attempt": 1, "timestamp": "2026-12-27T00:00:02Z", "text": ',"b":2}'},
            )
            # Subscribers receive both events IMMEDIATELY (<50ms) BEFORE slow DB persist (150ms) completes!
            hb_ev = await asyncio.wait_for(sub_q.get(), timeout=0.05)
            tok1 = await asyncio.wait_for(sub_q.get(), timeout=0.05)
            tok2 = await asyncio.wait_for(sub_q.get(), timeout=0.05)
            t_rx = time.monotonic()
            assert hb_ev["type"] == "heartbeat"
            assert tok1["seq"] == 1
            assert tok2["seq"] == 2
            assert (t_rx - t_emit) < 0.12

            await rm._flush_persistence(run_id)
            assert len(persist_done_times) >= 1

        # Verify Postgres persisted tokens in order WITHOUT bloating DB with heartbeats
        async with app.state.session_factory() as s:
            rows = await ProjectRepository(s).get_run_events(run_id)
            assert [r.event_type for r in rows] == ["token", "token"]
            assert [r.payload["seq"] for r in rows] == [1, 2]

        # Test OllamaClient heartbeat callback triggers during slow stream chunks
        hb_phases: list[tuple[str, int]] = []

        class _SlowResp:
            status_code = 200
            async def __aenter__(self): return self
            async def __aexit__(self, *a): return False
            async def aiter_lines(self):
                await asyncio.sleep(0.18)
                yield json.dumps({"message": {"content": '{"ok": true}'}, "done": False})
                yield json.dumps({"message": {"content": ""}, "done": True, "done_reason": "stop", "prompt_eval_count": 10, "eval_count": 5})

        class _SlowClient:
            def __init__(self, **kw): pass
            async def __aenter__(self): return self
            async def __aexit__(self, *a): return False
            def stream(self, *a, **kw): return _SlowResp()

        with patch("app.llm.ollama_client.httpx.AsyncClient", new=_SlowClient):
            res = await OllamaClient(test_settings).chat_json(
                system_prompt="sys",
                user_prompt="usr",
                json_schema={"type": "object"},
                on_heartbeat=lambda phase, ms: _append_hb(hb_phases, phase, ms),
                heartbeat_interval_s=0.05,
            )
        assert res.data == {"ok": True}
        assert any("Loading model / reading prompt" in p for p, _ in hb_phases)


async def _append_hb(lst: list[tuple[str, int]], phase: str, ms: int) -> None:
    lst.append((phase, ms))
