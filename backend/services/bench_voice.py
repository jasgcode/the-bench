"""The bench's optional voices: a short list counsel picks from at setup.

The standard voice is whatever ``get_tts_provider()`` returns. This module adds
an opt-in on top of it, per hearing:

* the catalog in ``config/bench_voices.toml`` names the voices on offer;
* ``select_voice`` records a hearing's choice when its ``config`` frame arrives;
* ``provider_for`` wraps the standard provider so the chosen voice speaks, and
  the standard one takes over, for the rest of that connection, the first time
  the chosen voice fails.

The catalog offers nothing unless ``ELEVENLABS_API_KEY`` is set, so a
deployment without a key behaves exactly as it did before this existed.

Logs carry ids, status and lengths only, never the words spoken.
"""

from __future__ import annotations

import logging
import os
import re
import threading
import tomllib
from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import cast

from services.tts_provider import ElevenLabsTTSProvider, TTSProvider, Viseme

logger = logging.getLogger("the-bench.bench_voice")

CATALOG_PATH = Path(__file__).resolve().parent.parent / "config" / "bench_voices.toml"

MAX_VOICES = 12
MAX_ID_CHARS = 64
MAX_NAME_CHARS = 60
MAX_DESCRIPTION_CHARS = 200

_ID_RE = re.compile(r"^[a-z0-9_]{1,64}$")
# The voice id goes into a URL path, so it is held to what ElevenLabs issues.
_VOICE_ID_RE = re.compile(r"^[A-Za-z0-9]{8,64}$")
_PLACEHOLDER_KEYS = {"change-me", "your-key-here", "your-key"}


@dataclass(frozen=True, slots=True)
class BenchVoice:
    id: str
    name: str
    description: str
    voice_id: str


@dataclass(frozen=True, slots=True)
class VoiceCatalog:
    version: int
    model: str
    output_format: str
    timeout_seconds: float
    voices: tuple[BenchVoice, ...]

    def voice(self, voice_id: str) -> BenchVoice | None:
        return next((voice for voice in self.voices if voice.id == voice_id), None)


def _text(table: Mapping[str, object], key: str, where: str, limit: int) -> str:
    value = table.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{where}: '{key}' must be a non-empty string")
    if len(value) > limit:
        raise ValueError(f"{where}: '{key}' may not exceed {limit} characters")
    return value.strip()


def parse_catalog(data: Mapping[str, object]) -> VoiceCatalog:
    """Check the file and return the catalog, naming the entry that is wrong."""
    version = data.get("version")
    if not isinstance(version, int) or isinstance(version, bool) or version < 1:
        raise ValueError("bench_voices: 'version' must be a positive whole number")
    model = _text(data, "model", "bench_voices", 100)
    output_format = _text(data, "output_format", "bench_voices", 40)
    if not output_format.startswith("mp3_"):
        raise ValueError(
            "bench_voices: 'output_format' must be an MP3 format such as mp3_44100_128"
        )
    timeout = data.get("timeout_seconds")
    if not isinstance(timeout, int | float) or isinstance(timeout, bool) or not 1 <= timeout <= 60:
        raise ValueError("bench_voices: 'timeout_seconds' must be between 1 and 60")

    raw_voices = data.get("voices", [])
    if not isinstance(raw_voices, list) or len(raw_voices) > MAX_VOICES:
        raise ValueError(f"bench_voices: 'voices' may hold at most {MAX_VOICES} entries")
    if not all(isinstance(raw, dict) for raw in raw_voices):
        raise ValueError("bench_voices: every entry under 'voices' must be a table")
    voices: list[BenchVoice] = []
    for index, raw in enumerate(cast("list[Mapping[str, object]]", raw_voices), start=1):
        where = f"bench_voices voice {index}"
        voice_key = _text(raw, "id", where, MAX_ID_CHARS)
        where = f"bench_voices voice '{voice_key}'"
        if not _ID_RE.fullmatch(voice_key):
            raise ValueError(f"{where}: 'id' may use lowercase letters, digits and underscores")
        if any(voice.id == voice_key for voice in voices):
            raise ValueError(f"{where}: 'id' is used twice")
        voice_id = _text(raw, "voice_id", where, 64)
        if not _VOICE_ID_RE.fullmatch(voice_id):
            raise ValueError(f"{where}: 'voice_id' does not look like an ElevenLabs voice id")
        voices.append(
            BenchVoice(
                id=voice_key,
                name=_text(raw, "name", where, MAX_NAME_CHARS),
                description=_text(raw, "description", where, MAX_DESCRIPTION_CHARS),
                voice_id=voice_id,
            )
        )
    return VoiceCatalog(
        version=version,
        model=model,
        output_format=output_format,
        timeout_seconds=float(timeout),
        voices=tuple(voices),
    )


@lru_cache(maxsize=1)
def load_catalog() -> VoiceCatalog:
    with CATALOG_PATH.open("rb") as handle:
        return parse_catalog(tomllib.load(handle))


def elevenlabs_api_key() -> str:
    """The server's key, or ``""`` when it is unset or still a placeholder."""
    key = os.getenv("ELEVENLABS_API_KEY", "").strip()
    if key.lower() in _PLACEHOLDER_KEYS or key.startswith("your-"):
        return ""
    return key


def available_voices() -> tuple[BenchVoice, ...]:
    """The voices a hearing may choose right now. Empty means standard only.

    A missing key is the ordinary "not turned on" case. A catalog that will not
    load is a deployment fault: it is logged, and the hearing still runs on the
    standard voice.
    """
    if not elevenlabs_api_key():
        return ()
    try:
        return load_catalog().voices
    except (OSError, ValueError) as exc:
        logger.warning("Bench voice catalog failed to load: %s", exc)
        return ()


def parse_bench_voice(value: object) -> str | None:
    """Check the ``bench_voice`` field of a ``config`` frame.

    Absent or empty means the standard voice. Anything that is not a short id
    is refused. An id that is well formed but not on offer is not an error
    here: ``select_voice`` falls back to the standard voice for it, so a
    hearing saved before a voice was removed still runs.
    """
    if value is None or value == "":
        return None
    if not isinstance(value, str) or not _ID_RE.fullmatch(value):
        raise ValueError("WebSocket bench_voice is invalid")
    return value


# ── Per-hearing choice ───────────────────────────────────────────────────────

_LOCK = threading.Lock()
_SELECTED: dict[str, BenchVoice] = {}
_FELL_BACK: set[str] = set()


def select_voice(session_id: str, value: object) -> BenchVoice | None:
    """Record the voice a hearing chose. Returns it, or None for the standard voice."""
    chosen_id = parse_bench_voice(value)
    chosen = next((voice for voice in available_voices() if voice.id == chosen_id), None)
    with _LOCK:
        _FELL_BACK.discard(session_id)
        if chosen is None:
            _SELECTED.pop(session_id, None)
        else:
            _SELECTED[session_id] = chosen
    if chosen_id is not None and chosen is None:
        logger.info("Bench voice %s is not on offer; using the standard voice", chosen_id)
    return chosen


def selected_voice(session_id: str) -> BenchVoice | None:
    """The chosen voice while it is still speaking for this hearing."""
    with _LOCK:
        if session_id in _FELL_BACK:
            return None
        return _SELECTED.get(session_id)


def release(session_id: str) -> None:
    """Forget a hearing's choice. Called when its session is released."""
    with _LOCK:
        _SELECTED.pop(session_id, None)
        _FELL_BACK.discard(session_id)


def _fall_back(session_id: str) -> None:
    with _LOCK:
        _FELL_BACK.add(session_id)


class HearingVoiceProvider(TTSProvider):
    """The hearing's chosen voice, with the standard voice behind it.

    The first failure of the chosen voice hands the turn, and every later turn
    on this connection, to the standard provider. Trying the chosen voice again
    each turn would make counsel wait out its timeout before every question.
    """

    def __init__(self, session_id: str, chosen: TTSProvider, standard: TTSProvider) -> None:
        self._session_id = session_id
        self._chosen = chosen
        self._standard = standard
        self.audio_format = chosen.audio_format

    async def _chosen_audio(self, text: str) -> str:
        try:
            audio = await self._chosen.synthesize(text)
        except Exception as exc:
            # The provider's errors name a status or an exception type, never the text.
            logger.warning(
                "Bench voice failed; standard voice takes over (%d chars): %s", len(text), exc
            )
            audio = ""
        if not audio:
            _fall_back(self._session_id)
            self.audio_format = self._standard.audio_format
        return audio

    async def synthesize(self, text: str, voice: str = "default") -> str:
        return await self._chosen_audio(text) or await self._standard.synthesize(text, voice=voice)

    async def synthesize_with_visemes(
        self, text: str, voice: str = "default"
    ) -> tuple[str, list[Viseme]]:
        audio = await self._chosen_audio(text)
        if audio:
            # No viseme track: the avatar's mouth follows loudness for these voices.
            return audio, []
        return await self._standard.synthesize_with_visemes(text, voice=voice)


def provider_for(session_id: str, standard: TTSProvider) -> TTSProvider:
    """The provider that should speak the bench's next turn in this hearing."""
    chosen = selected_voice(session_id)
    api_key = elevenlabs_api_key()
    if chosen is None or not api_key:
        return standard
    try:
        catalog = load_catalog()
    except (OSError, ValueError):
        return standard
    return HearingVoiceProvider(
        session_id,
        ElevenLabsTTSProvider(
            api_key=api_key,
            voice_id=chosen.voice_id,
            model=catalog.model,
            output_format=catalog.output_format,
            timeout_seconds=catalog.timeout_seconds,
        ),
        standard,
    )
