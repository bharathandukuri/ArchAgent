import asyncio
import json
import uuid

import httpx
import pytest
import respx

from app.config import Settings
from app.main import create_app


@pytest.fixture
def test_settings() -> Settings:
    return Settings(
        database_url="postgresql+asyncpg://archagent:archagent@localhost:5432/archagent",
        ollama_base_url="http://localhost:11434",
        ollama_model="qwen3:4b",
    )


def _ollama_chat_resp(content_obj: dict, done_reason: str = "stop") -> httpx.Response:
    text = json.dumps(content_obj)
    chunks = [
        {"model": "qwen3:4b", "message": {"role": "assistant", "content": text}, "done": False},
        {
            "model": "qwen3:4b",
            "message": {"role": "assistant", "content": ""},
            "done": True,
            "done_reason": done_reason,
            "prompt_eval_count": 100,
            "eval_count": 50,
        },
    ]
    ndjson = "\n".join(json.dumps(c) for c in chunks) + "\n"
    return httpx.Response(200, content=ndjson.encode("utf-8"), headers={"Content-Type": "application/x-ndjson"})


@pytest.mark.asyncio
@respx.mock
async def test_full_api_lifecycle_and_edge_cases(test_settings, sample_spec):
    app = create_app(test_settings)

    scope_payload = {
        "intent": "generate",
        "title": sample_spec.title,
        "summary": sample_spec.summary,
        "user_scale": {"dau": 1_000_000, "p99_latency_ms": 80, "availability_sla": "99.95%"},
        "clarifying_questions": [],
    }
    ops_payload = {
        "actors": sample_spec.actors,
        "proposed_dau": 50_000,
        "proposed_dau_reason": "Default link shortener",
        "proposed_retention_years": 5,
        "proposed_p99_latency_ms": 100,
        "proposed_availability_sla": "99.9%",
        "operations": [op.model_dump() for op in sample_spec.operations],
    }

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            # 1. generate
            _ollama_chat_resp(scope_payload),
            _ollama_chat_resp(ops_payload),
            _ollama_chat_resp(sample_spec.hld.model_dump()),
            _ollama_chat_resp(sample_spec.erd.model_dump()),
            _ollama_chat_resp(sample_spec.lld.model_dump()),
            _ollama_chat_resp(sample_spec.api.model_dump()),
            _ollama_chat_resp({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
            # 2. refine (qa - no mutation)
            _ollama_chat_resp({"mode": "qa", "answer": "Redis avoids Postgres hot-key overload."}),
            # 3. refine (modify - creates v2)
            _ollama_chat_resp(
                {
                    "mode": "modify",
                    "answer": "Increased retention to 10 years.",
                    "mutations": {
                        "change_summary": "Update retention to 10 years",
                        "operations": [{"op": "update_scale", "retention_years": 10}],
                    },
                }
            ),
            # 4. mermaid repair
            _ollama_chat_resp({"repaired_code": "flowchart TD\n  A[Client] --> B[API]"}),
            # 5. stream generate
            _ollama_chat_resp(scope_payload),
            _ollama_chat_resp(ops_payload),
            _ollama_chat_resp(sample_spec.hld.model_dump()),
            _ollama_chat_resp(sample_spec.erd.model_dump()),
            _ollama_chat_resp(sample_spec.lld.model_dump()),
            _ollama_chat_resp(sample_spec.api.model_dump()),
            _ollama_chat_resp({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
            # 6. stream refine (creates v2 on streamed project)
            _ollama_chat_resp(
                {
                    "mode": "modify",
                    "answer": "Streamed refinement complete.",
                    "mutations": {
                        "change_summary": "Streamed retention 12 yrs",
                        "operations": [{"op": "update_scale", "retention_years": 12}],
                    },
                }
            ),
            # 7. plan-scale (100x)
            _ollama_chat_resp(
                {
                    "bottleneck": "Primary DB saturated at 100x traffic.",
                    "added_or_changed": ["Added kafka_queue for async writes at 150,000 RPS"],
                    "summary": "Added Kafka buffer for 100x scale.",
                    "mutations": {
                        "change_summary": "Scale plan 100x",
                        "operations": [
                            {
                                "op": "upsert_node",
                                "node": {
                                    "id": "kafka_queue",
                                    "label": "Kafka Queue",
                                    "kind": "queue",
                                    "technology": "Kafka",
                                    "layer": "async",
                                    "responsibilities": ["Buffer analytics writes"],
                                    "justification": "Buffers 100x peak RPS of 600,000.",
                                },
                            },
                            {
                                "op": "add_edge",
                                "edge": {
                                    "source": "shortener_svc",
                                    "target": "kafka_queue",
                                    "protocol": "Kafka",
                                    "label": "Publish events",
                                    "async_flow": True,
                                },
                            },
                        ],
                    },
                }
            ),
            # 8. generate error (off_topic)
            _ollama_chat_resp(
                {
                    "intent": "off_topic",
                    "title": "Off topic",
                    "summary": "Not architecture",
                    "user_scale": {},
                    "clarifying_questions": ["Ask about software architecture."],
                }
            ),
        ]
    )
    respx.get("http://localhost:11434/api/tags").mock(
        side_effect=[
            httpx.Response(200, json={"models": [{"name": "qwen3:4b"}]}),
            httpx.ConnectError("Connection refused"),
        ]
    )

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            health = await client.get("/api/health")
            assert health.status_code == 200
            assert health.json()["db"] == "ok"
            assert health.json()["ollama"] == "ok"

            health2 = await client.get("/api/health")
            assert health2.status_code == 200
            assert health2.json()["ollama"] == "unreachable"

            # Generate v1
            gen = await client.post(
                "/api/projects/generate",
                json={"prompt": "Design a URL shortener for 1M DAU"},
            )
            assert gen.status_code == 201, gen.text
            data = gen.json()
            project_id = data["project"]["id"]
            assert data["version"]["version_num"] == 1
            assert data["artifacts"]["hld_mermaid"].startswith("flowchart TD")

            fetched = await client.get(f"/api/projects/{project_id}")
            assert fetched.status_code == 200
            assert fetched.json()["artifacts"]["erd_mermaid"].startswith("erDiagram")

            listed = await client.get("/api/projects")
            assert listed.status_code == 200
            assert any(p["id"] == project_id for p in listed.json())

            # Refine QA
            qa_resp = await client.post(
                f"/api/projects/{project_id}/refine",
                json={"query": "Why Redis?"},
            )
            assert qa_resp.status_code == 200
            assert qa_resp.json()["mutated"] is False
            assert qa_resp.json()["version"]["version_num"] == 1

            # Refine modify creates v2 with parent_version_id == v1.id
            mod_resp = await client.post(
                f"/api/projects/{project_id}/refine",
                json={"query": "Keep data for 10 years", "base_version_num": 1},
            )
            assert mod_resp.status_code == 200
            assert mod_resp.json()["mutated"] is True
            v1_id = data["version"]["id"]
            assert mod_resp.json()["version"]["version_num"] == 2
            assert mod_resp.json()["version"]["parent_version_id"] == v1_id
            assert mod_resp.json()["version"]["arch_spec"]["scale_metrics"]["retention_years"] == 10

            # Version checks & 404s
            v1 = await client.get(f"/api/projects/{project_id}/versions/1")
            assert v1.status_code == 200
            assert v1.json()["version"]["arch_spec"]["scale_metrics"]["retention_years"] == 5

            assert (await client.get(f"/api/projects/{project_id}/versions/99")).status_code == 404
            missing_id = str(uuid.uuid4())
            assert (await client.get(f"/api/projects/{missing_id}")).status_code == 404
            assert (await client.get(f"/api/projects/{missing_id}/versions/1")).status_code == 404
            assert (
                await client.post(f"/api/projects/{missing_id}/refine", json={"query": "hello"})
            ).status_code == 404
            assert (
                await client.post(
                    f"/api/projects/{project_id}/refine",
                    json={"query": "hello", "base_version_num": 99},
                )
            ).status_code == 404

            # Mermaid repair
            rep = await client.post(
                "/api/mermaid/repair",
                json={"code": "flowchart TD\n  A --> [Broken", "error": "Parse error"},
            )
            assert rep.status_code == 200
            assert "flowchart TD" in rep.json()["repaired_code"]

            # SSE streaming generate with structured events
            stream_resp = await client.post(
                "/api/projects/generate/stream",
                json={"prompt": "Design a URL shortener via stream"},
            )
            assert stream_resp.status_code == 200
            events = [
                json.loads(line.removeprefix("data: "))
                for line in stream_resp.text.splitlines()
                if line.startswith("data: ")
            ]
            assert any(e["type"] == "stage_start" and e["stage"] == "scope" for e in events)
            assert any(e["type"] == "token" and e["stage"] == "hld" for e in events)
            assert any(e["type"] == "stage_done" and e["stage"] == "api" for e in events)
            assert events[-1]["type"] == "complete"
            streamed_pid = events[-1]["data"]["project"]["id"]

            # SSE streaming refine
            refine_stream = await client.post(
                f"/api/projects/{streamed_pid}/refine/stream",
                json={"query": "Keep data 12 years"},
            )
            assert refine_stream.status_code == 200
            ref_events = [
                json.loads(line.removeprefix("data: "))
                for line in refine_stream.text.splitlines()
                if line.startswith("data: ")
            ]
            assert any(e["type"] == "stage_start" and e["stage"] == "refine" for e in ref_events)
            assert ref_events[-1]["type"] == "complete"
            assert ref_events[-1]["data"]["version"]["version_num"] == 2

            # Update assumptions deterministically (no LLM call!)
            assump = await client.post(
                f"/api/projects/{project_id}/assumptions",
                json={"dau": 2_000_000, "base_version_num": 1},
            )
            assert assump.status_code == 200
            assert assump.json()["version"]["version_num"] == 3
            assert assump.json()["version"]["scale_metrics"]["dau"] == 2_000_000
            assert assump.json()["version"]["scale_metrics"]["provenance"]["dau"] == "given"
            assert assump.json()["version"]["scale_metrics"]["provenance"]["avg_rps"] == "calculated"

            # Plan for scale (100x) via REST creates v4 in same project
            scaled = await client.post(
                f"/api/projects/{project_id}/plan-scale",
                json={"multiplier": 100, "base_version_num": 1},
            )
            assert scaled.status_code == 200, scaled.text
            assert scaled.json()["version"]["version_num"] == 4
            assert scaled.json()["project"]["id"] == project_id
            assert "Primary DB saturated" in scaled.json()["bottleneck"]
            assert scaled.json()["version"]["scale_metrics"]["dau"] == 100_000_000

            # Off-topic returns 422
            bad_gen = await client.post(
                "/api/projects/generate",
                json={"prompt": "Write a poem about clouds"},
            )
            assert bad_gen.status_code == 422

            # Prompt excerpt, rename (PATCH), and delete (DELETE)
            listed_after = (await client.get("/api/projects")).json()
            target_summary = next(p for p in listed_after if p["id"] == project_id)
            assert "URL shortener" in target_summary["prompt_excerpt"]

            renamed = await client.patch(
                f"/api/projects/{project_id}",
                json={"title": "Renamed URL Service"},
            )
            assert renamed.status_code == 200
            assert renamed.json()["title"] == "Renamed URL Service"

            deleted = await client.delete(f"/api/projects/{project_id}")
            assert deleted.status_code == 204
            assert (await client.get(f"/api/projects/{project_id}")).status_code == 404
            assert (await client.delete(f"/api/projects/{project_id}")).status_code == 404
            assert (
                await client.patch(f"/api/projects/{project_id}", json={"title": "Nope"})
            ).status_code == 404


@pytest.mark.asyncio
@respx.mock
async def test_refine_from_older_version_branches_parent_and_increments_latest_plus_one(
    test_settings, sample_spec
):
    app = create_app(test_settings)
    scope_payload = {
        "intent": "generate",
        "title": sample_spec.title,
        "summary": sample_spec.summary,
        "user_scale": {},
        "clarifying_questions": [],
    }
    ops_payload = {
        "actors": sample_spec.actors,
        "proposed_dau": 50_000,
        "proposed_dau_reason": "Default link shortener",
        "proposed_retention_years": 5,
        "proposed_p99_latency_ms": 100,
        "proposed_availability_sla": "99.9%",
        "operations": [op.model_dump() for op in sample_spec.operations],
    }
    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            _ollama_chat_resp(scope_payload),
            _ollama_chat_resp(ops_payload),
            _ollama_chat_resp(sample_spec.hld.model_dump()),
            _ollama_chat_resp(sample_spec.erd.model_dump()),
            _ollama_chat_resp(sample_spec.lld.model_dump()),
            _ollama_chat_resp(sample_spec.api.model_dump()),
            _ollama_chat_resp({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
            _ollama_chat_resp(
                {
                    "mode": "modify",
                    "answer": "v2 retention",
                    "mutations": {
                        "change_summary": "v2 change",
                        "operations": [{"op": "update_scale", "retention_years": 7}],
                    },
                }
            ),
            _ollama_chat_resp(
                {
                    "mode": "modify",
                    "answer": "v3 from v1",
                    "mutations": {
                        "change_summary": "v3 from v1",
                        "operations": [{"op": "update_scale", "retention_years": 9}],
                    },
                }
            ),
        ]
    )

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            v1_resp = (
                await client.post("/api/projects/generate", json={"prompt": "URL shortener"})
            ).json()
            pid = v1_resp["project"]["id"]
            v1_id = v1_resp["version"]["id"]

            v2_resp = (
                await client.post(
                    f"/api/projects/{pid}/refine",
                    json={"query": "7 years", "base_version_num": 1},
                )
            ).json()
            assert v2_resp["version"]["version_num"] == 2
            assert v2_resp["version"]["parent_version_id"] == v1_id

            v3_resp = (
                await client.post(
                    f"/api/projects/{pid}/refine",
                    json={"query": "9 years", "base_version_num": 1},
                )
            ).json()
            assert v3_resp["version"]["version_num"] == 3
            assert v3_resp["version"]["parent_version_id"] == v1_id


@pytest.mark.asyncio
@respx.mock
async def test_ollama_errors_return_503_on_rest_and_error_event_on_stream(test_settings):
    app = create_app(test_settings)
    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            httpx.ConnectError("Connection refused"),
            httpx.ReadTimeout("Read timed out"),
            httpx.ConnectError("Connection refused"),
        ]
    )

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            gen_err = await client.post("/api/projects/generate", json={"prompt": "Design chat app"})
            assert gen_err.status_code == 503
            assert "Ollama" in gen_err.json()["detail"]

            repair_err = await client.post(
                "/api/mermaid/repair", json={"code": "graph TD", "error": "syntax"}
            )
            assert repair_err.status_code == 503
            assert "timed out" in repair_err.json()["detail"]

            stream_err = await client.post(
                "/api/projects/generate/stream", json={"prompt": "Design chat app"}
            )
            assert stream_err.status_code == 200
            events = [
                json.loads(line.removeprefix("data: "))
                for line in stream_err.text.splitlines()
                if line.startswith("data: ")
            ]
            assert events[-1]["type"] == "error"
            assert "Ollama" in events[-1]["message"]


@pytest.mark.asyncio
async def test_sse_stream_cancels_background_task_on_disconnect(test_settings):
    from fastapi import Request

    from app.api.routes import _sse_stream_with_disconnect

    cancelled = asyncio.Event()
    queue: asyncio.Queue[str | None] = asyncio.Queue()

    async def slow_worker() -> None:
        try:
            await queue.put("data: {\"type\": \"stage_start\"}\n\n")
            await asyncio.sleep(10)
        except asyncio.CancelledError:
            cancelled.set()
            raise

    async def receive():
        return {"type": "http.disconnect"}

    scope = {
        "type": "http",
        "method": "POST",
        "path": "/api/projects/generate/stream",
        "headers": [],
    }
    request = Request(scope, receive=receive)
    resp = _sse_stream_with_disconnect(request, queue, slow_worker())

    # Allow slow_worker coroutine to start and enter try/sleep block
    await asyncio.sleep(0)
    chunks = [chunk async for chunk in resp.body_iterator]
    assert chunks == []
    assert cancelled.is_set()


@pytest.mark.asyncio
@respx.mock
async def test_regenerate_match_and_transactional_merge(test_settings, sample_spec):
    app = create_app(test_settings)
    scope_payload = {
        "intent": "generate",
        "title": sample_spec.title,
        "summary": sample_spec.summary,
        "user_scale": {},
        "clarifying_questions": [],
    }
    ops_payload = {
        "actors": sample_spec.actors,
        "proposed_dau": 50_000,
        "proposed_dau_reason": "Link service",
        "proposed_retention_years": 5,
        "proposed_p99_latency_ms": 100,
        "proposed_availability_sla": "99.9%",
        "operations": [op.model_dump() for op in sample_spec.operations],
    }

    def _one_gen_batch():
        return [
            _ollama_chat_resp(scope_payload),
            _ollama_chat_resp(ops_payload),
            _ollama_chat_resp(sample_spec.hld.model_dump()),
            _ollama_chat_resp(sample_spec.erd.model_dump()),
            _ollama_chat_resp(sample_spec.lld.model_dump()),
            _ollama_chat_resp(sample_spec.api.model_dump()),
            _ollama_chat_resp({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
        ]

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            *_one_gen_batch(),  # Project A v1
            *_one_gen_batch(),  # Project A v2 (via /regenerate)
            *_one_gen_batch(),  # Project B v1
        ]
    )

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            proj_a = (
                await client.post(
                    "/api/projects/generate",
                    json={"prompt": "Design a URL shortener for custom short links"},
                )
            ).json()
            pid_a = proj_a["project"]["id"]
            v1_a_id = proj_a["version"]["id"]

            # Regenerate inside Project A adds v2, never a second project
            regen = (
                await client.post(
                    f"/api/projects/{pid_a}/regenerate",
                    json={"prompt": "Design a URL shortener with analytics"},
                )
            ).json()
            assert regen["project"]["id"] == pid_a
            assert regen["version"]["version_num"] == 2
            assert regen["version"]["parent_version_id"] == v1_a_id

            # Match detects Project A for similar prompt
            matches = (
                await client.post(
                    "/api/projects/match",
                    json={"prompt": "Build a URL shortener service with custom links"},
                )
            ).json()
            assert any(m["project"]["id"] == pid_a for m in matches)

            # Separate Project B created afterwards
            proj_b = (
                await client.post(
                    "/api/projects/generate",
                    json={"prompt": "Another URL shortener duplicate"},
                )
            ).json()
            pid_b = proj_b["project"]["id"]
            v1_b_id = proj_b["version"]["id"]

            # Merge B into A -> 3 chronological versions, parent links kept, B deleted
            merged_resp = await client.post(
                "/api/projects/merge",
                json={
                    "target_project_id": pid_a,
                    "source_project_ids": [pid_b],
                    "new_title": "Unified URL Shortener",
                },
            )
            assert merged_resp.status_code == 200, merged_resp.text
            merged = merged_resp.json()
            assert merged["project"]["title"] == "Unified URL Shortener"
            assert [v["version_num"] for v in merged["versions"]] == [1, 2, 3]
            v2 = next(v for v in merged["versions"] if v["version_num"] == 2)
            assert v2["parent_version_id"] == v1_a_id
            assert merged["versions"][2]["id"] == v1_b_id
            assert (await client.get(f"/api/projects/{pid_b}")).status_code == 404

            # Invalid merge (target in sources) returns 422
            bad_merge = await client.post(
                "/api/projects/merge",
                json={"target_project_id": pid_a, "source_project_ids": [pid_a]},
            )
            assert bad_merge.status_code == 422
