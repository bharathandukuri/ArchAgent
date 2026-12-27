import re

import yaml

from app.schemas.spec import APISpec

_PATH_PARAM_RE = re.compile(r"\{([^}/]+)\}")


def _schema_props(fields: dict[str, str]) -> dict:
    return {
        "type": "object",
        "properties": {
            k: {"type": "string" if v not in ("integer", "number", "boolean") else v}
            for k, v in fields.items()
        },
    }


def _extract_path_params(full_path: str) -> list[str]:
    seen: set[str] = set()
    params: list[str] = []
    for name in _PATH_PARAM_RE.findall(full_path):
        if name not in seen:
            seen.add(name)
            params.append(name)
    return params


def normalize_api_path(base_path: str, path: str) -> tuple[str, str]:
    """Normalize base_path and endpoint path so base_path appears at most once."""
    clean_base = re.sub(r"/+", "/", (base_path or "").strip())
    if clean_base and not clean_base.startswith("/"):
        clean_base = f"/{clean_base}"
    clean_base = clean_base.rstrip("/")
    # Collapse accidental repetition inside base_path itself (e.g. /api/v1/api/v1)
    if clean_base:
        parts = [p for p in clean_base.split("/") if p]
        half = len(parts) // 2
        if half >= 1 and len(parts) % 2 == 0 and parts[:half] == parts[half:]:
            clean_base = "/" + "/".join(parts[:half])

    clean_rel = re.sub(r"/+", "/", (path or "/").strip())
    if not clean_rel.startswith("/"):
        clean_rel = f"/{clean_rel}"

    while clean_base and (clean_rel == clean_base or clean_rel.startswith(f"{clean_base}/")):
        clean_rel = clean_rel[len(clean_base) :] or "/"
        if not clean_rel.startswith("/"):
            clean_rel = f"/{clean_rel}"

    if len(clean_rel) > 1:
        clean_rel = clean_rel.rstrip("/")

    if clean_base:
        full_path = f"{clean_base}{clean_rel}" if clean_rel != "/" else clean_base
    else:
        full_path = clean_rel
    return clean_rel, full_path


def compile_openapi_yaml(title: str, summary: str, api: APISpec) -> str:
    """Compile APISpec into an OpenAPI 3.1.0 YAML document."""
    paths: dict[str, dict] = {}

    for ep in api.endpoints:
        _, full_path = normalize_api_path(api.base_path, ep.path)
        method = ep.method.lower()

        operation: dict = {
            "summary": ep.summary,
            "x-service-id": ep.service_id,
            "x-tables-touched": ep.tables_touched,
            "responses": {
                "200": {
                    "description": "Success",
                    "content": {
                        "application/json": {
                            "schema": _schema_props(ep.response_schema or {"status": "string"})
                        }
                    },
                }
            },
        }
        path_params = _extract_path_params(full_path)
        if path_params:
            operation["parameters"] = [
                {
                    "name": param,
                    "in": "path",
                    "required": True,
                    "schema": {"type": "string"},
                }
                for param in path_params
            ]
        if ep.auth_required:
            operation["security"] = [{"bearerAuth": []}]
        if ep.rate_limit_rpm is not None:
            operation["x-rate-limit-rpm"] = ep.rate_limit_rpm
        if ep.request_schema and method in ("post", "put", "patch"):
            operation["requestBody"] = {
                "required": True,
                "content": {
                    "application/json": {
                        "schema": _schema_props(ep.request_schema)
                    }
                },
            }

        paths.setdefault(full_path, {})[method] = operation

    doc = {
        "openapi": "3.1.0",
        "info": {
            "title": title,
            "version": "1.0.0",
            "description": summary,
        },
        "paths": paths,
        "components": {
            "securitySchemes": {
                "bearerAuth": {"type": "http", "scheme": "bearer", "bearerFormat": "JWT"}
            }
        },
    }
    return yaml.safe_dump(doc, sort_keys=False)
