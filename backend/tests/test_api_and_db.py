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
    return httpx.Response(
        200,
        json={
            "model": "qwen3:4b",
            "done": True,
            "done_reason": done_reason,
            "message": {"role": "assistant", "content": json.dumps(content_obj)},
        },
    )


@pytest.mark.asyncio
@respx.mock
async def test_full_api_lifecycle_and_edge_cases(test_settings, sample_spec):
    app = create_app(test_settings)

    scope_payload = {
        "intent": "generate",
        "title": sample_spec.title,
        "summary": sample_spec.summary,
        "missing_numbers": ["retention_years"],
        "scale_metrics": sample_spec.scale_metrics.model_dump(),
        "clarifying_questions": [],
    }

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            # 1. generate
            _ollama_chat_resp(scope_payload),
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
            _ollama_chat_resp(sample_spec.hld.model_dump()),
            _ollama_chat_resp(sample_spec.erd.model_dump()),
            _ollama_chat_resp(sample_spec.lld.model_dump()),
            _ollama_chat_resp(sample_spec.api.model_dump()),
            _ollama_chat_resp({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
            # 6. generate error (off_topic)
            _ollama_chat_resp(
                {
                    "intent": "off_topic",
                    "title": "Off topic",
                    "summary": "Not architecture",
                    "missing_numbers": [],
                    "scale_metrics": sample_spec.scale_metrics.model_dump(),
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
            # Health ok
            health = await client.get("/api/health")
            assert health.status_code == 200
            assert health.json()["db"] == "ok"
            assert health.json()["ollama"] == "ok"

            # Health degraded/unreachable ollama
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

            # Get & List
            fetched = await client.get(f"/api/projects/{project_id}")
            assert fetched.status_code == 200
            assert fetched.json()["artifacts"]["erd_mermaid"].startswith("erDiagram")

            listed = await client.get("/api/projects")
            assert listed.status_code == 200
            assert any(p["id"] == project_id for p in listed.json())

            # Refine QA does not bump version
            qa_resp = await client.post(
                f"/api/projects/{project_id}/refine",
                json={"query": "Why Redis?"},
            )
            assert qa_resp.status_code == 200
            assert qa_resp.json()["mutated"] is False
            assert qa_resp.json()["version"]["version_num"] == 1

            # Refine modify creates v2
            mod_resp = await client.post(
                f"/api/projects/{project_id}/refine",
                json={"query": "Keep data for 10 years", "base_version_num": 1},
            )
            assert mod_resp.status_code == 200
            assert mod_resp.json()["mutated"] is True
            assert mod_resp.json()["version"]["version_num"] == 2
            assert mod_resp.json()["version"]["arch_spec"]["scale_metrics"]["retention_years"] == 10

            # Fetch v1 & missing version 99 & missing project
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

            # SSE streaming generate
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
            assert any(e["type"] == "progress" and e["stage"] == "scope" for e in events)
            assert events[-1]["type"] == "complete"
            assert events[-1]["data"]["version"]["version_num"] == 1

            # Off-topic returns 422
            bad_gen = await client.post(
                "/api/projects/generate",
                json={"prompt": "Write a poem about clouds"},
            )
            assert bad_gen.status_code == 422
