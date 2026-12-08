"""Counsel's opt-in to ElevenLabs Scribe for turning their speech into text.

The standard transcriber is Azure Speech, which the browser reaches with a
short-lived token from ``/api/hearing/speech-token``. A student can instead
choose ElevenLabs Scribe at setup. The browser then streams the microphone to
ElevenLabs' realtime socket directly, with a single-use token this module mints
from the server's key, so the key never reaches the browser.

Nothing is offered without ``ELEVENLABS_API_KEY`` (the same key the bench
voices use), so a deployment without one behaves as before.

Logs carry status codes only, never a token.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from typing import cast

from services.bench_voice import elevenlabs_api_key

DEFAULT_MODEL = "scribe_v2_realtime"
# ElevenLabs' realtime models. scribe_v3_live is the successor and takes the
# same socket; switching is one environment variable.
KNOWN_MODELS = frozenset({"scribe_v2_realtime", "scribe_v3_live"})
# A single-use token "expires after 15 minutes" and is consumed by one connection.
TOKEN_LIFETIME_SECONDS = 15 * 60
_TOKEN_RE = re.compile(r"^[A-Za-z0-9_\-.]{8,512}$")


class ScribeTokenError(RuntimeError):
    """ElevenLabs did not issue a token. The message carries no secret."""


@dataclass(frozen=True, slots=True)
class ScribeToken:
    token: str
    model_id: str
    expires_in_seconds: int


def scribe_model() -> str:
    """The realtime model, from ``ELEVENLABS_STT_MODEL`` when it names a known one."""
    model = os.getenv("ELEVENLABS_STT_MODEL", "").strip()
    return model if model in KNOWN_MODELS else DEFAULT_MODEL


def scribe_available() -> bool:
    """Whether the setup form may offer ElevenLabs transcription."""
    return bool(elevenlabs_api_key())


def _base_url() -> str:
    return (os.getenv("ELEVENLABS_BASE_URL", "").strip() or "https://api.elevenlabs.io").rstrip("/")


async def mint_scribe_token(*, transport: object | None = None) -> ScribeToken:
    """Ask ElevenLabs for a single-use realtime transcription token.

    *transport* is for tests (an ``httpx.MockTransport``); production leaves it unset.
    """
    api_key = elevenlabs_api_key()
    if not api_key:
        raise ScribeTokenError("ElevenLabs is not configured")
    import httpx

    try:
        async with httpx.AsyncClient(
            timeout=10,
            transport=cast("httpx.AsyncBaseTransport | None", transport),
        ) as client:
            response = await client.post(
                f"{_base_url()}/v1/single-use-token/realtime_scribe",
                headers={"xi-api-key": api_key},
            )
    except httpx.HTTPError as exc:
        raise ScribeTokenError(f"ElevenLabs token request failed ({type(exc).__name__})") from None
    if response.status_code != 200:
        raise ScribeTokenError(f"ElevenLabs answered {response.status_code}")
    try:
        body = response.json()
    except ValueError:
        raise ScribeTokenError("ElevenLabs token response was not JSON") from None
    token = body.get("token") if isinstance(body, dict) else None
    if not isinstance(token, str) or not _TOKEN_RE.fullmatch(token):
        raise ScribeTokenError("ElevenLabs token response had no usable token")
    return ScribeToken(
        token=token, model_id=scribe_model(), expires_in_seconds=TOKEN_LIFETIME_SECONDS
    )
