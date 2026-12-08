"""The engine seam: the loader picks a provider, and swapping it changes the routes."""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from domain.auth.dependency import AuthenticatedUser, get_approved_user, get_current_user
from engine import Engine, EngineUnavailableError, get_engine, set_engine
from engine.demo import DemoEngine
from engine.models import (
    AgentResponse,
    AgentsListResponse,
    BriefAnalysis,
    EngineStatus,
    JudgeInstructionsResponse,
    OpposingBriefDraft,
    PredictedTopicSets,
    SocraticReply,
)
from main import app

USER = AuthenticatedUser(id="seam-user", email="seam@example.test", session_id="s", org_id=None)


class StubEngine(Engine):
    """A second provider: enough to prove the routes follow whichever is mounted."""

    def status(self) -> EngineStatus:
        return EngineStatus(name="stub", label="Stub", ready=True)

    def panel(self) -> AgentsListResponse:
        judge = AgentResponse(
            id="stub_judge",
            name="Stub Judge",
            color="#000000",
            description="",
            triggers=[],
            example_questions=[],
            extra_prompt="",
        )
        return AgentsListResponse(
            agents=[judge], default_panel_ids=["stub_judge"], system_prompt_template=""
        )

    def judge_instructions(self) -> JudgeInstructionsResponse:
        return JudgeInstructionsResponse(
            version=1, sections=[], settings=[], benches=[], question_types=[]
        )

    async def analyze_brief(self, text: str, *, prompt: str | None) -> BriefAnalysis:
        return BriefAnalysis(suggested_title="stub", model_output="", model="stub")

    async def draft_opposing_brief(self, source_text: str, side: str) -> OpposingBriefDraft:
        raise EngineUnavailableError("stub does not draft")

    async def predict_agenda(self, request, emit) -> PredictedTopicSets:
        emit({"type": "status", "data": {"phase": "stub", "detail": ""}})
        return PredictedTopicSets(
            case_summary="stub", key_legal_issues=[], predictions=[], total_predictions=0
        )

    async def socratic_reply(self, topic, focus, turns) -> SocraticReply:
        return SocraticReply(feedback=None, question="Stub question?", source="model")

    def open_hearing(self, hearing):
        raise NotImplementedError


@pytest.fixture()
def client(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("APP_ENV", "development")
    app.dependency_overrides[get_approved_user] = lambda: USER
    app.dependency_overrides[get_current_user] = lambda: USER
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()
        set_engine(None)


def test_development_defaults_to_the_demo_engine(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BENCH_ENGINE", raising=False)
    monkeypatch.setenv("APP_ENV", "development")
    set_engine(None)
    assert isinstance(get_engine(), DemoEngine)
    set_engine(None)


def test_production_refuses_to_guess_an_engine(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BENCH_ENGINE", raising=False)
    monkeypatch.setenv("APP_ENV", "production")
    set_engine(None)
    with pytest.raises(RuntimeError, match="BENCH_ENGINE"):
        get_engine()
    set_engine(None)


def test_a_factory_path_selects_an_out_of_tree_engine(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BENCH_ENGINE", f"{__name__}:StubEngine")
    set_engine(None)
    assert get_engine().status().name == "stub"
    set_engine(None)


def test_an_unknown_engine_name_fails_loudly(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BENCH_ENGINE", "no-such-engine")
    set_engine(None)
    with pytest.raises(RuntimeError, match="not an installed engine"):
        get_engine()
    set_engine(None)


def test_swapping_the_engine_changes_what_the_routes_serve(client: TestClient) -> None:
    set_engine(DemoEngine())
    demo_ids = {a["id"] for a in client.get("/api/agents").json()["agents"]}
    set_engine(StubEngine())
    stub_ids = {a["id"] for a in client.get("/api/agents").json()["agents"]}
    assert "stub_judge" in stub_ids
    assert demo_ids.isdisjoint(stub_ids)
    assert client.get("/api/features").json()["engine"]["name"] == "stub"


def test_an_engine_that_does_not_offer_a_feature_answers_503(client: TestClient) -> None:
    set_engine(StubEngine())
    response = client.post(
        "/api/documents/opposing-brief",
        json={"source_text": "x" * 300, "user_role": "appellant"},
    )
    assert response.status_code == 503
    assert response.json()["detail"] == "stub does not draft"


def test_agenda_stream_relays_engine_events_then_done(client: TestClient) -> None:
    set_engine(StubEngine())
    response = client.post(
        "/api/projected-timeline/generate-stream",
        json={"appellant_brief": "A", "appellee_brief": "B"},
    )
    events = [line for line in response.text.splitlines() if line.startswith("data: ")]
    assert '"type": "status"' in events[0]
    assert '"type": "done"' in events[-1]
