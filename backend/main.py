"""The Bench API: auth, user data, quotas, speech, and the hearing socket.

Every judgement (reading briefs, predicting the agenda, the bench's
questions, the score) comes from the engine chosen at boot; see
``engine/contract.py``.
"""

import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from starlette.middleware.trustedhost import TrustedHostMiddleware

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from domain.agenda.router import router as agenda_router  # noqa: E402
from domain.agents.router import router as agents_router  # noqa: E402
from domain.auth.dependency import validate_production_auth_configuration  # noqa: E402
from domain.auth.router import router as auth_router  # noqa: E402
from domain.auth.websocket_tickets import WebSocketQueryRedactionMiddleware  # noqa: E402
from domain.bench_voices import router as bench_voices_router  # noqa: E402
from domain.court_guides.router import router as court_guides_router  # noqa: E402
from domain.documents.router import router as documents_router  # noqa: E402
from domain.feedback.router import router as feedback_router  # noqa: E402
from domain.hearing.router import router as hearing_router  # noqa: E402
from domain.hearing_socket.route import hearing_websocket  # noqa: E402
from domain.judge_instructions.router import router as judge_instructions_router  # noqa: E402
from domain.sessions.router import router as sessions_router  # noqa: E402
from domain.socratic.router import router as socratic_router  # noqa: E402
from domain.usage.router import router as usage_router  # noqa: E402
from domain.user_state.router import router as user_state_router  # noqa: E402
from engine import get_engine  # noqa: E402
from engine.models import EngineStatus  # noqa: E402
from observability import configure_logging  # noqa: E402
from services.azure_ai_config import azure_speech_from_env  # noqa: E402
from services.cloud_state import validate_production_cloud_configuration  # noqa: E402
from services.workos_directory import (  # noqa: E402
    validate_production_workos_directory_configuration,
)

configure_logging()
logger = logging.getLogger("the-bench.main")


def _is_production() -> bool:
    return os.getenv("APP_ENV", "").strip().lower() == "production"


def _fastapi_documentation_urls() -> dict[str, str | None]:
    if _is_production():
        return {"docs_url": None, "redoc_url": None, "openapi_url": None}
    return {"docs_url": "/docs", "redoc_url": "/redoc", "openapi_url": "/openapi.json"}


def _csv_env(name: str) -> list[str]:
    return [value.strip() for value in os.getenv(name, "").split(",") if value.strip()]


def validate_production_http_configuration() -> None:
    if not _is_production():
        return
    origins = _csv_env("CORS_ORIGINS")
    if not origins or "*" in origins:
        raise RuntimeError("Production CORS_ORIGINS must be an explicit frontend origin list")
    trusted_hosts = _csv_env("TRUSTED_HOSTS")
    if not trusted_hosts or "*" in trusted_hosts:
        raise RuntimeError("Production TRUSTED_HOSTS must be an explicit API host list")


@asynccontextmanager
async def lifespan(app: FastAPI):
    validate_production_auth_configuration()
    validate_production_cloud_configuration()
    validate_production_http_configuration()
    validate_production_workos_directory_configuration()
    engine = get_engine()  # raises here, at boot, if BENCH_ENGINE is unusable
    await engine.startup()
    try:
        yield
    finally:
        await engine.shutdown()


_documentation_urls = _fastapi_documentation_urls()
app = FastAPI(
    title="The Bench",
    lifespan=lifespan,
    docs_url=_documentation_urls["docs_url"],
    redoc_url=_documentation_urls["redoc_url"],
    openapi_url=_documentation_urls["openapi_url"],
)

_origins = _csv_env("CORS_ORIGINS") or ["http://localhost:5173"]
_trusted_hosts = _csv_env("TRUSTED_HOSTS") or ["*"]
app.add_middleware(TrustedHostMiddleware, allowed_hosts=_trusted_hosts)
app.add_middleware(WebSocketQueryRedactionMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)
for router in (
    auth_router,
    agents_router,
    agenda_router,
    documents_router,
    hearing_router,
    court_guides_router,
    judge_instructions_router,
    bench_voices_router,
    user_state_router,
    usage_router,
    sessions_router,
    socratic_router,
    feedback_router,
):
    app.include_router(router)
app.add_api_websocket_route("/ws/multi-agent/{session_id}", hearing_websocket)


class HealthResponse(BaseModel):
    status: str


def production_dependencies_ready() -> bool:
    if not _is_production():
        return True
    try:
        validate_production_auth_configuration()
        validate_production_cloud_configuration()
        validate_production_http_configuration()
        validate_production_workos_directory_configuration()
    except (RuntimeError, ValueError):
        return False
    speech = azure_speech_from_env()
    return bool(speech.api_key and speech.region and get_engine().status().ready)


class FeatureAvailability(BaseModel):
    status: str
    label: str


class FeatureAvailabilityResponse(BaseModel):
    hearing: FeatureAvailability
    research: FeatureAvailability
    judge_search: FeatureAvailability
    socratic: FeatureAvailability
    show_performance_score: bool = False
    debug_ui: bool = False
    engine: EngineStatus


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name, "").strip().lower()
    if not raw:
        return default
    return raw in {"1", "true", "yes", "on"}


@app.get("/api/features")
def feature_availability() -> FeatureAvailabilityResponse:
    engine = get_engine().status()
    hearing = "available" if engine.ready else "under_construction"
    socratic = "available" if engine.capabilities.get("socratic", True) else "under_construction"
    return FeatureAvailabilityResponse(
        hearing=FeatureAvailability(status=hearing, label="Hearing"),
        research=FeatureAvailability(status="under_construction", label="Research"),
        judge_search=FeatureAvailability(status="under_construction", label="Judge Search"),
        socratic=FeatureAvailability(status=socratic, label="Socratic Method"),
        show_performance_score=_env_bool("SHOW_PERFORMANCE_SCORE", default=False),
        debug_ui=not _is_production(),
        engine=engine,
    )


@app.get("/health")
def health() -> HealthResponse:
    return HealthResponse(status="ok")


@app.get("/ready", response_model=HealthResponse)
def readiness(response: Response) -> HealthResponse:
    if not production_dependencies_ready():
        response.status_code = 503
        return HealthResponse(status="not_ready")
    return HealthResponse(status="ready")
