import json

import httpx
import pytest
import respx

from app.agents import ArchOrchestrator
from app.config import Settings
from app.llm.ollama_client import OllamaClient


def _ndjson_resp(content_obj: dict, *, thinking: str = "") -> httpx.Response:
    text = json.dumps(content_obj)
    chunks = []
    if thinking:
        chunks.append(
            {"model": "qwen3:4b", "message": {"role": "assistant", "thinking": thinking, "content": ""}, "done": False}
        )
    chunks.append({"model": "qwen3:4b", "message": {"role": "assistant", "content": text}, "done": False})
    chunks.append(
        {
            "model": "qwen3:4b",
            "message": {"role": "assistant", "content": ""},
            "done": True,
            "done_reason": "stop",
            "prompt_eval_count": 50,
            "eval_count": 25,
        }
    )
    return httpx.Response(200, content="\n".join(json.dumps(c) for c in chunks) + "\n")


@pytest.mark.asyncio
@respx.mock
async def test_orchestrator_reviewer_loop_and_per_agent_model_override(sample_spec):
    settings = Settings(
        ollama_base_url="http://localhost:11434",
        ollama_model="qwen3:4b",
        agent_models={"data_modeler": "qwen3:1.7b"},
    )
    orchestrator = ArchOrchestrator(OllamaClient(settings), settings, max_review_rounds=2)

    scope_payload = {
        "intent": "generate",
        "title": sample_spec.title,
        "summary": sample_spec.summary,
        "user_scale": {"dau": 100_000},
        "workload_needs": [],
        "constraints": ["Low read latency"],
        "clarifying_questions": [],
    }
    ops_payload = {
        "actors": sample_spec.actors,
        "actor_shares": {"User": 0.9, "Visitor": 1.0},
        "proposed_dau": 50_000,
        "proposed_dau_reason": "Default",
        "proposed_retention_years": 5,
        "proposed_p99_latency_ms": 80,
        "proposed_availability_sla": "99.9%",
        "operations": [op.model_dump() for op in sample_spec.operations],
    }

    updated_erd = sample_spec.erd.model_dump()
    updated_erd["tables"][0]["columns"].append(
        {"name": "expires_at", "data_type": "timestamptz", "nullable": True, "primary_key": False, "unique": False, "indexed": True}
    )

    models_used: list[str] = []
    responses = [
        _ndjson_resp(scope_payload, thinking="Checking goals and numbers..."),
        _ndjson_resp(ops_payload),
        _ndjson_resp(sample_spec.hld.model_dump()),
        _ndjson_resp(sample_spec.erd.model_dump()),
        _ndjson_resp(sample_spec.lld.model_dump()),
        _ndjson_resp(sample_spec.api.model_dump()),
        _ndjson_resp({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
        # Round 1 review flags data_modeler
        _ndjson_resp(
            {
                "approved": False,
                "findings": [
                    {
                        "responsible_agent": "data_modeler",
                        "issue": "Add expires_at column with index to short_urls",
                        "severity": "medium",
                    }
                ],
            }
        ),
        # Only Data Modeler re-runs!
        _ndjson_resp(updated_erd),
        # Round 2 review approves
        _ndjson_resp({"approved": True, "findings": []}),
    ]

    def handler(req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content.decode())
        models_used.append(body["model"])
        return responses[len(models_used) - 1]

    respx.post("http://localhost:11434/api/chat").mock(side_effect=handler)

    events: list[dict] = []

    async def on_evt(e: dict) -> None:
        events.append(e)

    res = await orchestrator.generate("Design a URL shortener for 100k DAU", on_event=on_evt)
    assert res.unresolved_findings == []
    assert any(c.name == "expires_at" for c in res.spec.erd.tables[0].columns)
    # Verify per-agent model override used ONLY for data_modeler (calls 3 and 8, 0-indexed)
    assert models_used[0] == "qwen3:4b"
    assert models_used[3] == "qwen3:1.7b"
    assert models_used[8] == "qwen3:1.7b"
    assert len(models_used) == 10
    # Verify thinking events only emitted for step with thinking
    assert [e for e in events if e["type"] == "thinking"] != []
    assert all(e["stage"] == "scope" for e in events if e["type"] == "thinking")


@pytest.mark.asyncio
@respx.mock
async def test_orchestrator_surfaces_unresolved_findings_after_max_2_rounds(sample_spec):
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    orchestrator = ArchOrchestrator(OllamaClient(settings), settings, max_review_rounds=2)

    scope_payload = {"intent": "generate", "title": sample_spec.title, "summary": sample_spec.summary, "user_scale": {"dau": 100_000}}
    ops_payload = {
        "actors": sample_spec.actors,
        "proposed_dau": 50_000,
        "proposed_dau_reason": "Default",
        "operations": [op.model_dump() for op in sample_spec.operations],
    }
    finding_report = {
        "approved": False,
        "findings": [
            {"responsible_agent": "flow_designer", "issue": "Add explicit rate limit error flow", "severity": "medium"}
        ],
    }

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            _ndjson_resp(scope_payload),
            _ndjson_resp(ops_payload),
            _ndjson_resp(sample_spec.hld.model_dump()),
            _ndjson_resp(sample_spec.erd.model_dump()),
            _ndjson_resp(sample_spec.lld.model_dump()),
            _ndjson_resp(sample_spec.api.model_dump()),
            _ndjson_resp({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
            _ndjson_resp(finding_report),  # Review round 1
            _ndjson_resp(sample_spec.lld.model_dump()),  # Fix attempt by flow_designer
            _ndjson_resp(finding_report),  # Review round 2 still unapproved -> stop & surface
        ]
    )

    events: list[dict] = []
    res = await orchestrator.generate("URL shortener", on_event=lambda e: _append_async(events, e))
    assert len(res.unresolved_findings) == 1
    assert "[flow_designer]" in res.unresolved_findings[0]
    assert res.spec.review_findings == res.unresolved_findings
    assert any(e["type"] == "review_unresolved" for e in events)


async def _append_async(lst: list[dict], item: dict) -> None:
    lst.append(item)


@pytest.mark.asyncio
@respx.mock
async def test_change_agent_plans_and_calls_only_affected_agents(sample_spec):
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    orchestrator = ArchOrchestrator(OllamaClient(settings), settings)

    updated_erd = sample_spec.erd.model_dump()
    updated_erd["tables"][0]["columns"].append(
        {"name": "tags", "data_type": "text", "nullable": True, "primary_key": False, "unique": False, "indexed": False}
    )

    route = respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            _ndjson_resp(
                {
                    "mode": "modify",
                    "answer": "Adding tags column to short_urls via Data Modeler.",
                    "plan_steps": ["Update ERD to add tags column on short_urls"],
                    "affected_agents": ["data_modeler"],
                    "mutations": None,
                }
            ),
            _ndjson_resp(updated_erd),
        ]
    )

    events: list[dict] = []
    res = await orchestrator.refine(
        sample_spec,
        "Store optional comma-separated tags on short URLs",
        on_event=lambda e: _append_async(events, e),
    )
    assert res.mutated is True
    assert route.call_count == 2  # Change Agent + Data Modeler only
    assert res.affected_agents == ["data_modeler"]
    assert any(c.name == "tags" for c in res.spec.erd.tables[0].columns)
    assert any(e["type"] == "plan" and e["affected_agents"] == ["data_modeler"] for e in events)


@pytest.mark.asyncio
@respx.mock
async def test_refine_preserves_given_scale_and_original_requirements(sample_spec):
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    orchestrator = ArchOrchestrator(OllamaClient(settings), settings)

    spec_with_given = sample_spec.model_copy(deep=True)
    spec_with_given.scale_metrics.concurrent_users = 500
    spec_with_given.scale_metrics.dau = 40_000
    spec_with_given.scale_metrics.provenance = {
        "dau": "given",
        "concurrent_users": "given",
        "p99_latency_ms": "assumed",
        "retention_years": "assumed",
        "availability_sla": "assumed",
    }

    updated_ops = {
        "actors": spec_with_given.actors,
        "actor_shares": {"User": 1.0, "Visitor": 1.0},
        "proposed_dau": 10_000,
        "proposed_dau_reason": "Proposed fallback should NOT override given 40k",
        "proposed_retention_years": 5,
        "proposed_p99_latency_ms": 80,
        "proposed_availability_sla": "99.9%",
        "operations": [op.model_dump() for op in spec_with_given.operations],
    }

    seen_bodies: list[dict] = []
    responses = [
        _ndjson_resp(
            {
                "mode": "modify",
                "answer": "Updating operations for audit tracking.",
                "plan_steps": ["Update Capacity Planner operations"],
                "affected_agents": ["capacity_planner"],
                "mutations": None,
            }
        ),
        _ndjson_resp(updated_ops),
    ]

    def handler(req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content.decode())
        seen_bodies.append(body)
        return responses[len(seen_bodies) - 1]

    respx.post("http://localhost:11434/api/chat").mock(side_effect=handler)

    original_req = "Build a high-throughput URL shortener for 40,000 DAU and 500 concurrent users"
    res = await orchestrator.refine(
        spec_with_given,
        "Track click analytics per short link",
        original_requirements=original_req,
    )

    assert res.mutated is True
    assert res.spec.scale_metrics.concurrent_users == 500
    assert res.spec.scale_metrics.dau == 40_000
    assert res.spec.scale_metrics.provenance["concurrent_users"] == "given"
    assert res.spec.scale_metrics.provenance["dau"] == "given"

    # ChangeAgent sends compact digest rather than verbose raw spec dump
    change_user_msg = seen_bodies[0]["messages"][1]["content"]
    assert "Current ArchitectureSpec Digest:" in change_user_msg
    # CapacityPlanner receives original requirements rather than only chat message
    cap_user_msg = seen_bodies[1]["messages"][1]["content"]
    assert f"Requirements: {original_req}" in cap_user_msg
    assert "Requested change: Track click analytics per short link" in cap_user_msg


@pytest.mark.asyncio
@respx.mock
async def test_reviewer_node_rename_cascades_to_flow_and_api_designers(sample_spec):
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    orchestrator = ArchOrchestrator(OllamaClient(settings), settings, max_review_rounds=2)

    scope_payload = {
        "intent": "generate",
        "title": sample_spec.title,
        "summary": sample_spec.summary,
        "user_scale": {"dau": 100_000},
    }
    ops_payload = {
        "actors": sample_spec.actors,
        "actor_shares": {"User": 0.9, "Visitor": 1.0},
        "proposed_dau": 50_000,
        "proposed_dau_reason": "Default",
        "operations": [op.model_dump() for op in sample_spec.operations],
    }

    renamed_hld = sample_spec.hld.model_dump()
    for node in renamed_hld["nodes"]:
        if node["id"] == "shortener_svc":
            node["id"] = "core_api"
            node["label"] = "Core API Service"
    for edge in renamed_hld["edges"]:
        if edge["source"] == "shortener_svc":
            edge["source"] = "core_api"
        if edge["target"] == "shortener_svc":
            edge["target"] = "core_api"

    updated_lld = sample_spec.lld.model_dump()
    for flow in updated_lld["sequence_flows"]:
        for step in flow["steps"]:
            if step["from_id"] == "shortener_svc":
                step["from_id"] = "core_api"
            if step["to_id"] == "shortener_svc":
                step["to_id"] = "core_api"

    updated_api = sample_spec.api.model_dump()
    for ep in updated_api["endpoints"]:
        if ep["service_id"] == "shortener_svc":
            ep["service_id"] = "core_api"

    responses = [
        _ndjson_resp(scope_payload),
        _ndjson_resp(ops_payload),
        _ndjson_resp(sample_spec.hld.model_dump()),
        _ndjson_resp(sample_spec.erd.model_dump()),
        _ndjson_resp(sample_spec.lld.model_dump()),
        _ndjson_resp(sample_spec.api.model_dump()),
        _ndjson_resp({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
        # Round 1 reviewer ONLY flags system_architect to rename service -> core_api
        _ndjson_resp(
            {
                "approved": False,
                "findings": [
                    {
                        "responsible_agent": "system_architect",
                        "issue": "Rename generic 'service' node ID to 'core_api'",
                        "severity": "medium",
                    }
                ],
            }
        ),
        _ndjson_resp(renamed_hld),
        # Orchestrator automatically cascades to flow_designer and api_designer!
        _ndjson_resp(updated_lld),
        _ndjson_resp(updated_api),
        # Round 2 review approves clean spec
        _ndjson_resp({"approved": True, "findings": []}),
    ]

    route = respx.post("http://localhost:11434/api/chat").mock(side_effect=responses)
    res = await orchestrator.generate("Design a URL shortener for 100k DAU")
    assert res.unresolved_findings == []
    assert route.call_count == 12
    assert any(n.id == "core_api" for n in res.spec.hld.nodes)
    assert all(ep.service_id == "core_api" for ep in res.spec.api.endpoints)
