"""ElevenLabs Scribe opt-in: the setup form's options route and the token route.

ElevenLabs is stood in for by ``httpx.MockTransport``; nothing here calls it.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import cast

import anyio
import httpx
import pytest
from fastapi import HTTPException

from domain.auth.dependency import AuthenticatedUser
from domain.hearing import router as hearing_router
from services import scribe_transcription
from services.scribe_transcription import (
    DEFAULT_MODEL,
    ScribeTokenError,
    mint_scribe_token,
    scribe_available,
    scribe_model,
)

USER = cast("AuthenticatedUser", SimpleNamespace(id="user-scribe"))


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("ELEVENLABS_API_KEY", "ELEVENLABS_STT_MODEL", "ELEVENLABS_BASE_URL"):
        monkeypatch.delenv(name, raising=False)


def _transport(status: int, body: object, seen: list[httpx.Request]) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(status, json=body)

    return httpx.MockTransport(handler)


def test_nothing_is_offered_without_a_key() -> None:
    assert scribe_available() is False
    options = hearing_router.transcription_options(USER)
    assert options.elevenlabs is False


def test_a_placeholder_key_is_not_a_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ELEVENLABS_API_KEY", "your-key-here")
    assert scribe_available() is False


def test_the_option_appears_with_a_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ELEVENLABS_API_KEY", "sk_test_key")
    options = hearing_router.transcription_options(USER)
    assert options.elevenlabs is True
    assert options.elevenlabs_model == "scribe_v2_realtime"


def test_the_model_is_v2_realtime_unless_a_known_one_is_named(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert scribe_model() == DEFAULT_MODEL == "scribe_v2_realtime"
    monkeypatch.setenv("ELEVENLABS_STT_MODEL", "scribe_v3_live")
    assert scribe_model() == "scribe_v3_live"
    monkeypatch.setenv("ELEVENLABS_STT_MODEL", "scribe_v9_imaginary")
    assert scribe_model() == DEFAULT_MODEL


def test_a_token_is_minted_with_the_server_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ELEVENLABS_API_KEY", "sk_test_key")
    seen: list[httpx.Request] = []

    minted = anyio.run(
        lambda: mint_scribe_token(transport=_transport(200, {"token": "sutkn_abc12345"}, seen))
    )

    assert minted.token == "sutkn_abc12345"
    assert minted.model_id == "scribe_v2_realtime"
    assert minted.expires_in_seconds == 900
    assert len(seen) == 1
    assert seen[0].method == "POST"
    assert str(seen[0].url) == "https://api.elevenlabs.io/v1/single-use-token/realtime_scribe"
    assert seen[0].headers["xi-api-key"] == "sk_test_key"


@pytest.mark.parametrize("status", [401, 500])
def test_a_refusal_is_an_error_without_the_body(
    monkeypatch: pytest.MonkeyPatch, status: int
) -> None:
    monkeypatch.setenv("ELEVENLABS_API_KEY", "sk_test_key")
    transport = _transport(status, {"detail": "secret-ish body"}, [])

    with pytest.raises(ScribeTokenError) as caught:
        anyio.run(lambda: mint_scribe_token(transport=transport))

    assert str(status) in str(caught.value)
    assert "secret-ish" not in str(caught.value)


@pytest.mark.parametrize("body", [{}, {"token": ""}, {"token": 42}, ["sutkn"], {"token": "a b"}])
def test_a_malformed_answer_is_an_error(monkeypatch: pytest.MonkeyPatch, body: object) -> None:
    monkeypatch.setenv("ELEVENLABS_API_KEY", "sk_test_key")
    with pytest.raises(ScribeTokenError):
        anyio.run(lambda: mint_scribe_token(transport=_transport(200, body, [])))


def test_the_token_route_is_503_without_a_key() -> None:
    with pytest.raises(HTTPException) as caught:
        anyio.run(hearing_router.scribe_token, USER)
    assert caught.value.status_code == 503


def test_the_token_route_is_502_when_elevenlabs_refuses(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ELEVENLABS_API_KEY", "sk_test_key")

    async def refuse(**_kwargs: object) -> scribe_transcription.ScribeToken:
        raise ScribeTokenError("ElevenLabs answered 401")

    monkeypatch.setattr(hearing_router, "mint_scribe_token", refuse)
    with pytest.raises(HTTPException) as caught:
        anyio.run(hearing_router.scribe_token, USER)
    assert caught.value.status_code == 502


def test_the_token_route_returns_the_token(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ELEVENLABS_API_KEY", "sk_test_key")

    async def mint(**_kwargs: object) -> scribe_transcription.ScribeToken:
        return scribe_transcription.ScribeToken(
            token="sutkn_abc12345", model_id="scribe_v2_realtime", expires_in_seconds=900
        )

    monkeypatch.setattr(hearing_router, "mint_scribe_token", mint)
    response = anyio.run(hearing_router.scribe_token, USER)
    assert response.token == "sutkn_abc12345"
    assert response.model_id == "scribe_v2_realtime"
