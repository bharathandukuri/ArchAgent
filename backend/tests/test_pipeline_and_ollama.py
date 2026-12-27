import json

import httpx
import pytest
import respx

from app.config import Settings
from app.llm.ollama_client import OllamaClient
from app.llm.pipeline import ArchPipeline, PipelineError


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
async def test_pipeline_generate_5_steps_with_dynamic_enums(sample_spec):
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    client = OllamaClient(settings)
    pipeline = ArchPipeline(client=client, settings=settings)

    captured_requests: list[dict] = []

    scope_payload = {
        "intent": "generate",
        "title": sample_spec.title,
        "summary": sample_spec.summary,
        "missing_numbers": ["retention_years"],
        "scale_metrics": sample_spec.scale_metrics.model_dump(),
        "clarifying_questions": [],
    }
    hld_payload = sample_spec.hld.model_dump()
    erd_payload = sample_spec.erd.model_dump()
    lld_payload = sample_spec.lld.model_dump()
    api_payload = sample_spec.api.model_dump()
    narrative_payload = {
        "tradeoffs": sample_spec.tradeoffs,
        "risks": sample_spec.risks,
    }

    responses = [
        _ollama_chat_resp(scope_payload),
        _ollama_chat_resp(hld_payload),
        _ollama_chat_resp(erd_payload),
        _ollama_chat_resp(lld_payload),
        _ollama_chat_resp(api_payload),
        _ollama_chat_resp(narrative_payload),
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode())
        captured_requests.append(body)
        return responses[len(captured_requests) - 1]

    respx.post("http://localhost:11434/api/chat").mock(side_effect=handler)

    result = await pipeline.generate("Design a URL shortener for 1M DAU")

    assert result.spec.title == "URL Shortener"
    assert len(captured_requests) == 6
    # Step 1 & 3 disable thinking
    assert captured_requests[0]["think"] is False
    assert captured_requests[2]["think"] is False
    # Step 4 (LLD) injects dynamic enum of HLD node IDs
    lld_schema_str = json.dumps(captured_requests[3]["format"])
    assert '"shortener_svc"' in lld_schema_str
    # Step 5 (API) injects dynamic enum of HLD node IDs & ERD table names
    api_schema_str = json.dumps(captured_requests[4]["format"])
    assert '"short_urls"' in api_schema_str
    assert '"shortener_svc"' in api_schema_str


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
        "missing_numbers": [],
        "scale_metrics": sample_spec.scale_metrics.model_dump(),
        "clarifying_questions": [],
    }
    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            _ollama_chat_resp(scope_payload),
            _ollama_chat_resp({}, done_reason="length"),
            _ollama_chat_resp({}, done_reason="length"),
            _ollama_chat_resp({}, done_reason="length"),
        ]
    )

    with pytest.raises(PipelineError, match="truncated"):
        await pipeline.generate("Design a chat app")


@pytest.mark.asyncio
@respx.mock
async def test_pipeline_retries_on_semantic_validation_error_and_succeeds(sample_spec):
    settings = Settings(ollama_base_url="http://localhost:11434", ollama_model="qwen3:4b")
    client = OllamaClient(settings)
    pipeline = ArchPipeline(client=client, settings=settings)

    scope_payload = {
        "intent": "generate",
        "title": sample_spec.title,
        "summary": sample_spec.summary,
        "missing_numbers": [],
        "scale_metrics": sample_spec.scale_metrics.model_dump(),
        "clarifying_questions": [],
    }
    bad_hld = sample_spec.hld.model_dump()
    bad_hld["edges"] = []  # invalid empty edges!

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            _ollama_chat_resp(scope_payload),
            _ollama_chat_resp(bad_hld),  # fails semantic check
            _ollama_chat_resp(sample_spec.hld.model_dump()),  # retry succeeds!
            _ollama_chat_resp(sample_spec.erd.model_dump()),
            _ollama_chat_resp(sample_spec.lld.model_dump()),
            _ollama_chat_resp(sample_spec.api.model_dump()),
            _ollama_chat_resp({"tradeoffs": ["t"], "risks": ["r"]}),
        ]
    )

    result = await pipeline.generate("Design URL shortener")
    assert len(result.spec.hld.edges) == len(sample_spec.hld.edges)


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
        "missing_numbers": [],
        "scale_metrics": sample_spec.scale_metrics.model_dump(),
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

    # 1. Q&A mode
    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            _ollama_chat_resp({"mode": "qa", "answer": "Redis is the hot-key SPOF if unsharded."}),
        ]
    )
    qa_res = await pipeline.refine(sample_spec, "What is the single point of failure?")
    assert qa_res.mutated is False
    assert "SPOF" in qa_res.answer
    assert qa_res.spec == sample_spec

    # 2. Modify mode
    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            _ollama_chat_resp(
                {
                    "mode": "modify",
                    "answer": "Updated peak RPS to 20,000.",
                    "mutations": {
                        "change_summary": "Scale peak RPS to 20k",
                        "operations": [
                            {"op": "update_scale", "peak_rps": 20000.0}
                        ],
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

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            httpx.Response(
                200,
                json={
                    "done": True,
                    "done_reason": "stop",
                    "message": {"content": "{not-valid-json"},
                },
            ),
            httpx.Response(
                200,
                json={
                    "done": True,
                    "done_reason": "stop",
                    "message": {"content": "[1, 2, 3]"},
                },
            ),
        ]
    )

    with pytest.raises(PipelineError, match="invalid JSON"):
        await pipeline.repair_mermaid("graph TD", "err")

    with pytest.raises(PipelineError, match="must be an object"):
        await pipeline.repair_mermaid("graph TD", "err")


@pytest.mark.asyncio
@respx.mock
async def test_ollama_client_raises_unavailable_on_connect_error_and_timeout():
    from app.llm.ollama_client import OllamaUnavailableError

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
