import copy
import json

import httpx
import pytest
import respx

from app.compilers import compile_all
from app.config import Settings
from app.main import create_app
from app.schemas.diff import compute_spec_diff
from app.schemas.spec import HLDEdge, HLDNode


def _ollama_chat_resp(content_obj: dict) -> httpx.Response:
    text = json.dumps(content_obj)
    chunks = [
        {"model": "qwen3:4b", "message": {"role": "assistant", "content": text}, "done": False},
        {
            "model": "qwen3:4b",
            "message": {"role": "assistant", "content": ""},
            "done": True,
            "done_reason": "stop",
            "prompt_eval_count": 60,
            "eval_count": 25,
        },
    ]
    ndjson = "\n".join(json.dumps(c) for c in chunks) + "\n"
    return httpx.Response(200, content=ndjson.encode("utf-8"))


def test_compute_spec_diff_and_hld_highlighting(sample_spec):
    after = copy.deepcopy(sample_spec)
    after.hld.nodes[2].label = "Shortener Service v2"
    after.hld.nodes.append(
        HLDNode(
            id="kafka_queue",
            label="Kafka Bus",
            kind="queue",
            technology="Kafka",
            layer="async",
            responsibilities=["Buffer"],
            justification="Buffers 6,000 peak RPS",
        )
    )
    after.hld.edges.append(
        HLDEdge(source="shortener_svc", target="kafka_queue", protocol="Kafka", label="Emit")
    )

    diff = compute_spec_diff(sample_spec, after)
    assert diff.added_nodes == ["kafka_queue"]
    assert diff.changed_nodes == ["shortener_svc"]
    assert diff.removed_nodes == []

    artifacts = compile_all(after, highlight=diff)
    assert "classDef added" in artifacts.hld_mermaid
    assert "class kafka_queue added;" in artifacts.hld_mermaid
    assert "class shortener_svc changed;" in artifacts.hld_mermaid


@pytest.mark.asyncio
@respx.mock
async def test_proposal_accept_direct_edit_diff_and_restore(sample_spec):
    settings = Settings(
        database_url="postgresql+asyncpg://archagent:archagent@localhost:5432/archagent",
        ollama_base_url="http://localhost:11434",
        ollama_model="qwen3:4b",
    )
    app = create_app(settings)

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

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            # Generate v1
            _ollama_chat_resp(scope_payload),
            _ollama_chat_resp(ops_payload),
            _ollama_chat_resp(sample_spec.hld.model_dump()),
            _ollama_chat_resp(sample_spec.erd.model_dump()),
            _ollama_chat_resp(sample_spec.lld.model_dump()),
            _ollama_chat_resp(sample_spec.api.model_dump()),
            _ollama_chat_resp({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
            # Proposed refine (does NOT save version yet)
            _ollama_chat_resp(
                {
                    "mode": "modify",
                    "answer": "Propose adding Kafka queue.",
                    "mutations": {
                        "change_summary": "Propose Kafka queue",
                        "operations": [
                            {
                                "op": "upsert_node",
                                "node": {
                                    "id": "kafka_queue",
                                    "label": "Kafka Queue",
                                    "kind": "queue",
                                    "technology": "Kafka",
                                    "layer": "async",
                                    "responsibilities": ["Async events"],
                                    "justification": "Buffers 6,000 peak RPS.",
                                },
                            },
                            {
                                "op": "add_edge",
                                "edge": {
                                    "source": "shortener_svc",
                                    "target": "kafka_queue",
                                    "protocol": "Kafka",
                                    "label": "Emit",
                                    "async_flow": True,
                                },
                            },
                        ],
                    },
                }
            ),
        ]
    )

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            v1 = (await client.post("/api/projects/generate", json={"prompt": "URL shortener"})).json()
            pid = v1["project"]["id"]

            # 1. Stream refine with propose=True does NOT create v2
            stream_resp = await client.post(
                f"/api/projects/{pid}/refine/stream",
                json={"query": "Add Kafka queue", "propose": True},
            )
            assert stream_resp.status_code == 200
            events = [
                json.loads(line.removeprefix("data: "))
                for line in stream_resp.text.splitlines()
                if line.startswith("data: ")
            ]
            complete_data = events[-1]["data"]
            assert "proposal" in complete_data
            proposal = complete_data["proposal"]
            assert proposal["diff"]["added_nodes"] == ["kafka_queue"]
            assert "class kafka_queue added;" in proposal["artifacts"]["hld_mermaid"]

            # Still only v1 in DB!
            assert len((await client.get(f"/api/projects/{pid}")).json()["versions"]) == 1

            # 2. Accept proposal creates v2
            accepted = await client.post(
                f"/api/projects/{pid}/accept-proposal",
                json={
                    "base_version_num": 1,
                    "user_prompt": proposal["user_prompt"],
                    "change_summary": proposal["change_summary"],
                    "spec": proposal["proposed_spec"],
                },
            )
            assert accepted.status_code == 200
            assert accepted.json()["version"]["version_num"] == 2

            # 3. Direct edit without LLM validates & creates v3
            direct = await client.post(
                f"/api/projects/{pid}/direct-edit",
                json={
                    "base_version_num": 2,
                    "operations": {
                        "change_summary": "Rename gateway",
                        "operations": [
                            {
                                "op": "upsert_node",
                                "node": {
                                    "id": "gateway",
                                    "label": "Kong API Gateway",
                                    "kind": "gateway",
                                    "technology": "Kong",
                                    "layer": "edge",
                                    "responsibilities": ["Routing"],
                                },
                            }
                        ],
                    },
                },
            )
            assert direct.status_code == 200
            assert direct.json()["version"]["version_num"] == 3

            # Invalid direct edit returns 422
            bad_direct = await client.post(
                f"/api/projects/{pid}/direct-edit",
                json={
                    "base_version_num": 3,
                    "operations": {
                        "change_summary": "Bad",
                        "operations": [{"op": "remove_node", "node_id": "shortener_svc"}],
                    },
                },
            )
            assert bad_direct.status_code == 422

            # 4. Diff between v1 and v3
            diff_resp = await client.get(f"/api/projects/{pid}/diff?from_v=1&to_v=3")
            assert diff_resp.status_code == 200
            assert diff_resp.json()["diff"]["added_nodes"] == ["kafka_queue"]
            assert diff_resp.json()["diff"]["changed_nodes"] == ["gateway"]

            # 5. Restore v1 creates v4 with parent_version_id == v1.id
            restored = await client.post(
                f"/api/projects/{pid}/restore",
                json={"version_num": 1},
            )
            assert restored.status_code == 200
            assert restored.json()["version"]["version_num"] == 4
            assert restored.json()["version"]["parent_version_id"] == v1["version"]["id"]
