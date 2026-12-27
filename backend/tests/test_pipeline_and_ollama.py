import json

import httpx
import pytest
import respx

from app.config import Settings
from app.llm.ollama_client import OllamaClient, OllamaUnavailableError
from app.llm.pipeline import ArchPipeline, PipelineError


def _ollama_chat_resp(
    content_obj: dict,
    done_reason: str = "stop",
    *,
    prompt_eval_count: int = 120,
    eval_count: int = 45,
) -> httpx.Response:
    text = json.dumps(content_obj)
    mid = max(1, len(text) // 2)
    chunks = [
        {"model": "qwen3:4b", "message": {"role": "assistant", "content": text[:mid]}, "done": False},
        {"model": "qwen3:4b", "message": {"role": "assistant", "content": text[mid:]}, "done": False},
        {
            "model": "qwen3:4b",
            "message": {"role": "assistant", "content": ""},
            "done": True,
            "done_reason": done_reason,
            "prompt_eval_count": prompt_eval_count,
            "eval_count": eval_count,
        },
    ]
    ndjson = "\n".join(json.dumps(c) for c in chunks) + "\n"
    return httpx.Response(200, content=ndjson.encode("utf-8"), headers={"Content-Type": "application/x-ndjson"})


@pytest.mark.asyncio
@respx.mock
async def test_pipeline_generate_5_steps_with_dynamic_enums_and_stream_events(sample_spec):
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    client = OllamaClient(settings)
    pipeline = ArchPipeline(client=client, settings=settings)

    captured_requests: list[dict] = []
    captured_events: list[dict] = []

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
        "proposed_dau_reason": "Regional link service",
        "proposed_retention_years": 5,
        "proposed_p99_latency_ms": 100,
        "proposed_availability_sla": "99.9%",
        "operations": [op.model_dump() for op in sample_spec.operations],
    }
    responses = [
        _ollama_chat_resp(scope_payload),
        _ollama_chat_resp(ops_payload),
        _ollama_chat_resp(sample_spec.hld.model_dump()),
        _ollama_chat_resp(sample_spec.erd.model_dump()),
        _ollama_chat_resp(sample_spec.lld.model_dump()),
        _ollama_chat_resp(sample_spec.api.model_dump()),
        _ollama_chat_resp({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
        _ollama_chat_resp({"approved": True, "findings": []}),
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode())
        captured_requests.append(body)
        return responses[len(captured_requests) - 1]

    respx.post("http://localhost:11434/api/chat").mock(side_effect=handler)

    async def on_event(evt: dict) -> None:
        captured_events.append(evt)

    result = await pipeline.generate("Design a URL shortener for 1M DAU", on_event=on_event)

    assert result.spec.title == "URL Shortener"
    assert result.spec.scale_metrics.dau == 1_000_000
    assert result.spec.scale_metrics.provenance["dau"] == "given"
    assert result.spec.scale_metrics.provenance["avg_rps"] == "calculated"
    assert len(captured_requests) == 8
    assert all(req["stream"] is True for req in captured_requests)
    assert captured_requests[0]["think"] is False
    assert captured_requests[3]["think"] is False

    lld_schema_str = json.dumps(captured_requests[4]["format"])
    assert '"shortener_svc"' in lld_schema_str
    api_schema_str = json.dumps(captured_requests[5]["format"])
    assert '"short_urls"' in api_schema_str
    assert '"shortener_svc"' in api_schema_str
    assert '"create_short_url"' in api_schema_str

    # Verify structured SSE event fields
    assert any(e["type"] == "stage_start" and e["stage"] == "scope" for e in captured_events)
    assert any(e["type"] == "stage_start" and e["stage"] == "operations" for e in captured_events)
    assert any(e["type"] == "token" and e["stage"] == "hld" and e["text"] for e in captured_events)
    done_evts = [e for e in captured_events if e["type"] == "stage_done"]
    assert len(done_evts) == 8
    for evt in captured_events:
        assert "stage" in evt
        assert "attempt" in evt
        assert "timestamp" in evt
    assert done_evts[0]["prompt_tokens"] == 120
    assert done_evts[0]["output_tokens"] == 45
    assert isinstance(done_evts[0]["duration_ms"], int)


@pytest.mark.asyncio
@respx.mock
async def test_pipeline_retries_on_length_truncation_then_fails(sample_spec):
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    client = OllamaClient(settings)
    pipeline = ArchPipeline(client=client, settings=settings)

    scope_payload = {
        "intent": "generate",
        "title": "Test",
        "summary": "Test",
        "user_scale": {},
        "clarifying_questions": [],
    }
    ops_payload = {
        "actors": sample_spec.actors,
        "proposed_dau": 50_000,
        "proposed_dau_reason": "Chat test",
        "proposed_retention_years": 3,
        "proposed_p99_latency_ms": 150,
        "proposed_availability_sla": "99.9%",
        "operations": [op.model_dump() for op in sample_spec.operations],
    }
    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            _ollama_chat_resp(scope_payload),
            _ollama_chat_resp(ops_payload),
            _ollama_chat_resp({}, done_reason="length"),
            _ollama_chat_resp({}, done_reason="length"),
            _ollama_chat_resp({}, done_reason="length"),
        ]
    )

    with pytest.raises(PipelineError, match="truncated"):
        await pipeline.generate("Design a chat app")


@pytest.mark.asyncio
@respx.mock
async def test_pipeline_emits_validation_error_and_retry_events_on_failure(sample_spec):
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    client = OllamaClient(settings)
    pipeline = ArchPipeline(client=client, settings=settings)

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
    bad_hld = sample_spec.hld.model_dump()
    bad_hld["edges"] = []

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            _ollama_chat_resp(scope_payload),
            _ollama_chat_resp(ops_payload),
            _ollama_chat_resp(bad_hld),
            _ollama_chat_resp(sample_spec.hld.model_dump()),
            _ollama_chat_resp(sample_spec.erd.model_dump()),
            _ollama_chat_resp(sample_spec.lld.model_dump()),
            _ollama_chat_resp(sample_spec.api.model_dump()),
            _ollama_chat_resp(
                {
                    "tradeoffs": ["Cache-aside Redis reduces PostgreSQL read load at high read ratios."],
                    "risks": ["Cache stampede on popular links mitigated with singleflight locking."],
                }
            ),
            _ollama_chat_resp({"approved": True, "findings": []}),
        ]
    )

    events: list[dict] = []

    async def on_event(evt: dict) -> None:
        events.append(evt)

    result = await pipeline.generate("Design URL shortener", on_event=on_event)
    assert len(result.spec.hld.edges) == len(sample_spec.hld.edges)

    hld_events = [e for e in events if e["stage"] == "hld"]
    assert any(e["type"] == "validation_error" and e["attempt"] == 1 for e in hld_events)
    assert any(e["type"] == "retry" and e["attempt"] == 2 for e in hld_events)
    assert any(e["type"] == "stage_done" and e["attempt"] == 2 for e in hld_events)


@pytest.mark.asyncio
@respx.mock
async def test_pipeline_rejects_off_topic_prompt(sample_spec):
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    client = OllamaClient(settings)
    pipeline = ArchPipeline(client=client, settings=settings)

    scope_payload = {
        "intent": "off_topic",
        "title": "Off topic",
        "summary": "Not a software architecture request",
        "user_scale": {},
        "clarifying_questions": ["Please describe a software system to design."],
    }
    route = respx.post("http://localhost:11434/api/chat").mock(
        return_value=_ollama_chat_resp(scope_payload)
    )

    with pytest.raises(PipelineError, match="architecture"):
        await pipeline.generate("Write me a poem about cats")
    assert route.call_count == 1


@pytest.mark.asyncio
@respx.mock
async def test_pipeline_refine_qa_does_not_mutate_and_modify_applies_ops(sample_spec):
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    client = OllamaClient(settings)
    pipeline = ArchPipeline(client=client, settings=settings)

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            _ollama_chat_resp({"mode": "qa", "answer": "Redis is the hot-key SPOF if unsharded."}),
        ]
    )
    qa_res = await pipeline.refine(sample_spec, "What is the single point of failure?")
    assert qa_res.mutated is False
    assert "SPOF" in qa_res.answer
    assert qa_res.spec == sample_spec

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            _ollama_chat_resp(
                {
                    "mode": "modify",
                    "answer": "Updated peak RPS to 20,000.",
                    "mutations": {
                        "change_summary": "Scale peak RPS to 20k",
                        "operations": [{"op": "update_scale", "peak_rps": 20000.0}],
                    },
                }
            ),
        ]
    )
    mod_res = await pipeline.refine(sample_spec, "Scale peak RPS to 20k")
    assert mod_res.mutated is True
    assert mod_res.spec.scale_metrics.peak_rps == 20000.0
    assert mod_res.change_summary == "Scale peak RPS to 20k"


@pytest.mark.asyncio
@respx.mock
async def test_ollama_client_rejects_malformed_json_and_non_object():
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    client = OllamaClient(settings)
    pipeline = ArchPipeline(client=client, settings=settings, max_retries=0)

    def raw_ndjson(text: str) -> httpx.Response:
        lines = [
            json.dumps({"message": {"content": text}, "done": False}),
            json.dumps({"message": {"content": ""}, "done": True, "done_reason": "stop"}),
        ]
        return httpx.Response(200, content=("\n".join(lines) + "\n").encode("utf-8"))

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            raw_ndjson("{not-valid-json"),
            raw_ndjson("[1, 2, 3]"),
        ]
    )

    with pytest.raises(PipelineError, match="invalid JSON"):
        await pipeline.repair_mermaid("graph TD", "err")

    with pytest.raises(PipelineError, match="must be an object"):
        await pipeline.repair_mermaid("graph TD", "err")


@pytest.mark.asyncio
@respx.mock
async def test_ollama_client_raises_unavailable_on_connect_error_and_timeout():
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    client = OllamaClient(settings)
    pipeline = ArchPipeline(client=client, settings=settings)

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            httpx.ConnectError("Connection refused"),
            httpx.ReadTimeout("Timed out"),
        ]
    )

    with pytest.raises(OllamaUnavailableError, match="Could not connect to Ollama"):
        await pipeline.repair_mermaid("graph TD", "err")

    with pytest.raises(OllamaUnavailableError, match="timed out"):
        await pipeline.repair_mermaid("graph TD", "err")


@pytest.mark.asyncio
@respx.mock
async def test_pipeline_plan_for_scale_computes_target_and_explains_bottleneck(sample_spec):
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    client = OllamaClient(settings)
    pipeline = ArchPipeline(client=client, settings=settings)

    respx.post("http://localhost:11434/api/chat").mock(
        return_value=_ollama_chat_resp(
            {
                "bottleneck": "Single primary Postgres hits read saturation at 15,000+ avg RPS.",
                "added_or_changed": ["Added postgres_replica for read scaling above 10,000 RPS"],
                "summary": "Added a read replica to absorb 10x read traffic.",
                "mutations": {
                    "change_summary": "Scale to 10x with read replica",
                    "operations": [
                        {
                            "op": "upsert_node",
                            "node": {
                                "id": "postgres_replica",
                                "label": "Postgres Read Replica",
                                "kind": "database",
                                "technology": "PostgreSQL 16",
                                "layer": "data",
                                "responsibilities": ["Serve read queries"],
                                "justification": "Required for 15,000+ avg RPS at 10x DAU.",
                            },
                        },
                        {
                            "op": "add_edge",
                            "edge": {
                                "source": "shortener_svc",
                                "target": "postgres_replica",
                                "protocol": "TCP",
                                "label": "Read queries",
                                "async_flow": False,
                            },
                        },
                    ],
                },
            }
        )
    )

    res = await pipeline.plan_for_scale(
        sample_spec,
        target_dau=sample_spec.scale_metrics.dau * 10,
        label="10x",
    )
    assert res.spec.scale_metrics.dau == 10_000_000
    assert "postgres_replica" in [n.id for n in res.spec.hld.nodes]
    assert "15,000+" in res.bottleneck
    assert len(res.added_or_changed) == 1
