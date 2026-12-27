from typing import Any

from pydantic import BaseModel

from app.agents.base import BaseAgent
from app.schemas.spec import IntentClassification


class RequirementsAnalystInput(BaseModel):
    user_prompt: str


class RequirementsAnalystAgent(BaseAgent[RequirementsAnalystInput, IntentClassification]):
    name = "requirements_analyst"
    stage = "scope"
    label = "Requirements Analyst"
    max_retries = 2
    use_classifier_model = True
    role_prompt = (
        "You are the Requirements Analyst agent. "
        "Classify any software/app/system design request as intent='generate' EVEN IF NO NUMBERS ARE GIVEN. "
        "Only set intent='off_topic' if completely unrelated to software systems. "
        "In user_scale, ONLY populate fields explicitly stated by the user "
        "(including concurrent_users when concurrency is mentioned, e.g. '500 concurrent users'); "
        "leave unmentioned fields null. Do NOT invent defaults. "
        "Detect workload_needs ONLY when genuinely required by the app: 'untrusted_code' (compiles/executes arbitrary user-submitted programming code such as coding judges, NOT promo codes, course codes, or QR codes), "
        "'long_jobs' (async background jobs), 'file_storage' (uploads/artifacts), "
        "'realtime' (live updates/chat). List key system constraints in constraints."
    )

    def start_message(self, payload: RequirementsAnalystInput) -> str:
        return "Analyzing goals, actors, constraints, given numbers, and workload needs..."

    def build_user_prompt(self, payload: RequirementsAnalystInput) -> str:
        return f"<user_request>\n{payload.user_prompt}\n</user_request>"

    def build_json_schema(self, payload: RequirementsAnalystInput) -> dict[str, Any]:
        return IntentClassification.model_json_schema()

    def validate_output(
        self, raw_data: dict[str, Any], payload: RequirementsAnalystInput
    ) -> IntentClassification:
        return IntentClassification.model_validate(raw_data)
