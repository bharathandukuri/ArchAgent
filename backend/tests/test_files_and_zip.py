import copy
import io
import json
import zipfile

import httpx
import pytest
import respx

from app.compilers.files_compiler import build_files_zip_bytes, compile_project_files
from app.main import create_app
from app.schemas.spec import HLDEdge, HLDNode, SequenceFlow, SequenceStep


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


def test_files_compiler_sanitizes_unique_sequences_and_tracks_diffs(sample_spec):
    spec1 = copy.deepcopy(sample_spec)
    spec1.lld.sequence_flows.append(
        SequenceFlow(
            name="Create / User!",
            description="Flow A",
            steps=[SequenceStep(from_id="client", to_id="shortener_svc", message="Send")],
        )
    )
    spec1.lld.sequence_flows.append(
        SequenceFlow(
            name="Create ? User",
            description="Flow B colliding sanitized name",
            steps=[SequenceStep(from_id="client", to_id="shortener_svc", message="Send")],
        )
    )

    out1 = compile_project_files(slug="url-shortener-123", version_num=1, spec=spec1)
    paths1 = [f.path for f in out1.files]
    assert "url-shortener-123/docs/design.md" in paths1
    assert "url-shortener-123/diagrams/hld.mmd" in paths1
    assert "url-shortener-123/diagrams/erd.mmd" in paths1
    assert "url-shortener-123/diagrams/sequences/create-user.mmd" in paths1
    assert "url-shortener-123/diagrams/sequences/create-user-2.mmd" in paths1
    assert "url-shortener-123/database/schema.sql" in paths1
    assert "url-shortener-123/api/openapi.yaml" in paths1
    assert "url-shortener-123/spec/architecture.json" in paths1
    assert len(paths1) == len(set(paths1))

    # v2 removes second duplicate flow & modifies HLD
    spec2 = copy.deepcopy(spec1)
    spec2.lld.sequence_flows = [spec2.lld.sequence_flows[0]]
    spec2.hld.nodes.append(
        HLDNode(
            id="analytics_worker",
            label="Analytics Worker",
            kind="worker",
            technology="Python",
            layer="compute",
            justification="Aggregates 1,500 avg RPS events asynchronously",
        )
    )
    spec2.hld.edges.append(HLDEdge(source="shortener_svc", target="analytics_worker", protocol="TCP", label="Emit"))

    out2 = compile_project_files(
        slug="url-shortener-123",
        version_num=2,
        spec=spec2,
        baseline_spec=spec1,
        compared_to_version_num=1,
    )
    by_path = {f.path: f for f in out2.files}
    assert by_path["url-shortener-123/diagrams/hld.mmd"].status == "changed"
    assert by_path["url-shortener-123/diagrams/erd.mmd"].status == "unchanged"
    assert "url-shortener-123/diagrams/sequences/create-user.mmd" in out2.removed_files
    assert "url-shortener-123/diagrams/sequences/create-user-2.mmd" in out2.removed_files

    zip_bytes = build_files_zip_bytes(slug="url-shortener-123", spec=spec2)
    with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
        names = set(zf.namelist())
        assert "url-shortener-123/database/schema.sql" in names
        assert "url-shortener-123/spec/architecture.json" in names


@pytest.mark.asyncio
@respx.mock
async def test_files_endpoints_diff_and_zip_download(test_settings, sample_spec):
    app = create_app(test_settings)
    scope_payload = {"intent": "generate", "title": sample_spec.title, "summary": sample_spec.summary, "user_scale": {"dau": 100_000}}
    ops_payload = {
        "actors": sample_spec.actors,
        "proposed_dau": 50_000,
        "proposed_dau_reason": "Default",
        "operations": [op.model_dump() for op in sample_spec.operations],
    }

    respx.post("http://localhost:11434/api/chat").mock(
        side_effect=[
            _ndjson(scope_payload),
            _ndjson(ops_payload),
            _ndjson(sample_spec.hld.model_dump()),
            _ndjson(sample_spec.erd.model_dump()),
            _ndjson(sample_spec.lld.model_dump()),
            _ndjson(sample_spec.api.model_dump()),
            _ndjson({"tradeoffs": sample_spec.tradeoffs, "risks": sample_spec.risks}),
            _ndjson({"approved": True, "findings": []}),
        ]
    )

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            v1 = (await client.post("/api/projects/generate", json={"prompt": "URL shortener"})).json()
            pid = v1["project"]["id"]
            slug = v1["project"]["slug"]

            files_resp = await client.get(f"/api/projects/{pid}/files?v=1")
            assert files_resp.status_code == 200
            files_data = files_resp.json()
            assert files_data["version_num"] == 1
            assert any(f["path"] == f"{slug}/api/openapi.yaml" for f in files_data["files"])

            proposed_spec = copy.deepcopy(v1["version"]["arch_spec"])
            proposed_spec["hld"]["nodes"][0]["label"] = "Browser Client v2"
            diff_resp = await client.post(
                f"/api/projects/{pid}/files/diff",
                json={"base_version_num": 1, "spec": proposed_spec},
            )
            assert diff_resp.status_code == 200
            diff_files = {f["path"]: f for f in diff_resp.json()["files"]}
            assert diff_files[f"{slug}/diagrams/hld.mmd"]["status"] == "changed"
            assert diff_files[f"{slug}/database/schema.sql"]["status"] == "unchanged"

            zip_resp = await client.get(f"/api/projects/{pid}/files.zip?v=1")
            assert zip_resp.status_code == 200
            assert zip_resp.headers["content-type"] == "application/zip"
            with zipfile.ZipFile(io.BytesIO(zip_resp.content), "r") as zf:
                assert f"{slug}/docs/design.md" in zf.namelist()
