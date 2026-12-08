"""The hearing socket end to end, against the demo engine.

Pins the handshake close codes (4001, 4003, 4008), frame bounds (1008), and
one whole hearing: config, agenda, opening, a bench question drawn from the
agenda, and a score.
"""

from __future__ import annotations

import json
import time
from collections.abc import Iterator
from typing import Any

import pytest
from starlette.testclient import TestClient, WebSocketTestSession

from domain.auth.dependency import AuthenticatedUser
from domain.auth.websocket_tickets import websocket_ticket_store
from domain.hearing_socket import connection
from domain.hearing_socket.frames import parse_client_frame
from engine import set_engine
from engine.demo import DemoEngine
from main import app


def _user(user_id: str) -> AuthenticatedUser:
    return AuthenticatedUser(
        id=user_id, email=f"{user_id}@example.test", session_id=f"s_{user_id}", org_id=None
    )


@pytest.fixture()
def client(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("TTS_PROVIDER", "none")

    async def no_wait(_seconds: float) -> None:
        return None

    monkeypatch.setattr(connection.speech_queue, "_sleeper", no_wait)
    set_engine(DemoEngine())
    yield TestClient(app)
    set_engine(None)


def _dial(client: TestClient, user: AuthenticatedUser, hearing: str) -> WebSocketTestSession:
    ticket = websocket_ticket_store.issue(user, hearing)
    return client.websocket_connect(f"/ws/multi-agent/{hearing}?ticket={ticket}")


def _send(ws: WebSocketTestSession, kind: str, data: dict[str, Any]) -> None:
    ws.send_text(json.dumps({"type": kind, "data": data}))


def _until(ws: WebSocketTestSession, kind: str, limit: int = 20) -> dict[str, Any]:
    for _ in range(limit):
        frame = ws.receive_json()
        if frame["type"] == kind:
            return frame["data"]
    raise AssertionError(f"no {kind} frame")


def test_a_bad_ticket_closes_with_4001_after_accept(client: TestClient) -> None:
    with client.websocket_connect("/ws/multi-agent/h1?ticket=garbage") as ws:
        message = ws.receive()
    assert (message["type"], message["code"]) == ("websocket.close", 4001)


def test_a_malformed_hearing_id_closes_with_4003(client: TestClient) -> None:
    with client.websocket_connect("/ws/multi-agent/bad%20id?ticket=x") as ws:
        message = ws.receive()
    assert message["code"] == 4003


def test_a_second_live_hearing_for_the_same_user_is_4008(client: TestClient) -> None:
    user = _user("socket_double")
    with _dial(client, user, "first") as first:
        _send(first, "config", {"agents": []})
        _until(first, "config_ack")
        with _dial(client, user, "second") as second:
            message = second.receive()
        assert message["code"] == 4008


def test_a_stale_reservation_yields_to_a_reconnect(client: TestClient) -> None:
    user = _user("socket_stale")
    assert connection.hearings.try_reserve(user.id, f"{user.id}:dead")
    connection.hearings._reserved_at[f"{user.id}:dead"] = time.monotonic() - 60
    with _dial(client, user, "alive") as ws:
        _send(ws, "config", {"agents": []})
        assert _until(ws, "config_ack")["status"] == "ready"


def test_an_unknown_frame_type_closes_with_1008(client: TestClient) -> None:
    with _dial(client, _user("socket_bad_frame"), "h") as ws:
        _send(ws, "launch_missiles", {})
        message = ws.receive()
    assert message["code"] == 1008


def test_frame_bounds_reject_oversized_transcripts() -> None:
    with pytest.raises(ValueError):
        too_long = {"type": "browser_transcript", "data": {"text": "x" * 20_001}}
        parse_client_frame(json.dumps(too_long))
    with pytest.raises(ValueError):
        parse_client_frame(json.dumps({"type": "phase_change", "data": {"phase": "FLYING"}}))


def test_a_whole_hearing_against_the_demo_engine(client: TestClient) -> None:
    with _dial(client, _user("socket_full"), "full") as ws:
        _send(
            ws,
            "config",
            {"agents": [], "appellant_block_seconds": 0, "judge_settings": {"pace": ["hot"]}},
        )
        ack = _until(ws, "config_ack")
        assert ack["backend"] == "demo"
        assert ack["agent_count"] == 3

        agenda = {"agenda_items": [{"id": "a1", "topics": [{"title": "Waiver of the claim"}]}]}
        _send(ws, "set_agenda", agenda)
        assert _until(ws, "agenda_set_ack")["topics_indexed"] == 1
        assert "practice bench" in _until(ws, "hearing_opening")["text"]

        _send(ws, "phase_change", {"phase": "RECORDING", "stt_source": "browser"})
        assert _until(ws, "phase_update")["phase"] == "RECORDING"

        words = "May it please the court the record shows the claim was preserved below " * 3
        _send(ws, "browser_transcript", {"text": words})
        assert _until(ws, "transcript_update")["text"] == words.strip()
        question = _until(ws, "agent_question")
        assert "Waiver of the claim" in question["question"]
        assert question["selected"] is True

        _send(ws, "browser_transcript", {"text": words})
        _send(ws, "end_hearing", {})
        assert _until(ws, "phase_update")["phase"] == "ENDED"
        assert _until(ws, "hearing_evaluation")["status"] == "running"
        result = _until(ws, "hearing_evaluation")
        assert result["status"] == "done"
        assert result["evaluation"]["sections"][0]["rows"]


def test_speech_before_recording_is_ignored(client: TestClient) -> None:
    with _dial(client, _user("socket_early"), "early") as ws:
        _send(ws, "config", {"agents": []})
        _until(ws, "config_ack")
        _send(ws, "browser_transcript", {"text": "Not yet recording."})
        _send(ws, "phase_change", {"phase": "READY"})
        assert _until(ws, "phase_update")["phase"] == "READY"
