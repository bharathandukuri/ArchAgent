import yaml

from app.schemas.spec import APISpec


def _schema_props(fields: dict[str, str]) -> dict:
    return {
        "type": "object",
        "properties": {
            k: {"type": "string" if v not in ("integer", "number", "boolean") else v}
            for k, v in fields.items()
        },
    }


def compile_openapi_yaml(title: str, summary: str, api: APISpec) -> str:
    """Compile APISpec into an OpenAPI 3.1.0 YAML document."""
    base = api.base_path.rstrip("/")
    paths: dict[str, dict] = {}

    for ep in api.endpoints:
        rel = ep.path if ep.path.startswith("/") else f"/{ep.path}"
        full_path = f"{base}{rel}" if base and not rel.startswith(base) else rel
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
