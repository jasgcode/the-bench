"""Spoken bench turns: budgeted synthesis, a lip-sync track, and turn order.

:func:`synthesize_spoken` is the one path every spoken turn takes. It speaks
in the voice the hearing chose at setup (``services/bench_voice.py``),
charges the hearing's TTS budget, and degrades to text when the budget is
spent or the provider fails. :class:`SpeechQueue` sends one spoken frame at a
time per hearing, holding briefly after each so the browser's playback can
finish before the next voice starts.
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass, field
from typing import Any

import anyio

from services.bench_voice import provider_for
from services.hearing_budget import synthesize_track_with_budget

logger = logging.getLogger(__name__)

_MIN_SPEECH_SECONDS = 1.2
_MAX_SPEECH_SECONDS = 12.0
_WORDS_PER_SECOND = 2.65


def _estimated_speech_seconds(text: str) -> float:
    words = len([word for word in text.split() if word.strip()])
    if words <= 0:
        return _MIN_SPEECH_SECONDS
    return max(_MIN_SPEECH_SECONDS, min(_MAX_SPEECH_SECONDS, words / _WORDS_PER_SECOND + 0.35))


_VISEME_MAX_ID = 21
MAX_VISEME_TRACK = 1_500
"""Upper bound on track entries. Azure emits ~10 visemes per spoken second, and
the per-hearing TTS character budget keeps a bench turn well under two
minutes, so this only bites on a pathological provider. ~15kB of JSON at most."""


def compact_viseme_track(visemes: Iterable[tuple[int, int]]) -> list[list[int]]:
    """Bound a raw viseme stream into ``[[offset_ms, id], ...]`` for the wire.

    Drops ids outside Azure's 0-21, out-of-order offsets, and repeats of the
    previous id (the mouth is already there), then caps the length. The
    frontend holds each pose until the next entry, so dropping a repeat loses
    nothing.
    """
    track: list[list[int]] = []
    last_offset = -1
    last_id: int | None = None
    for offset, viseme_id in visemes:
        offset, viseme_id = int(offset), int(viseme_id)
        if not 0 <= viseme_id <= _VISEME_MAX_ID or offset < max(last_offset, 0):
            continue
        if viseme_id == last_id:
            continue
        track.append([offset, viseme_id])
        last_offset, last_id = offset, viseme_id
        if len(track) >= MAX_VISEME_TRACK:
            break
    return track


@dataclass(frozen=True)
class SpokenAudio:
    """One synthesized bench turn: audio (``""`` when degraded) plus its track."""

    audio: str
    audio_format: str
    visemes: list[list[int]] = field(default_factory=list)


async def synthesize_spoken(
    session_id: str, provider: Any, text: str, *, voice: str | None = None, owner: str
) -> SpokenAudio:
    """Budgeted synthesis with a compact viseme track. Never raises.

    The one path every spoken bench turn takes, whether through
    :meth:`SpeechService.synthesize_turn` or a call site that still resolves
    its own provider.
    """
    # A turn with no named voice is the bench speaking, and the bench speaks in
    # the voice the hearing chose at setup, if it chose one. A named voice is
    # opposing counsel's and is left alone. The budget below is charged once
    # either way, even when the chosen voice fails and the standard one re-speaks.
    if voice is None:
        provider = provider_for(session_id, provider)
    audio, visemes = await synthesize_track_with_budget(
        session_id, provider, text, voice=voice, owner=owner
    )
    track = compact_viseme_track(visemes) if audio else []
    return SpokenAudio(audio, provider.audio_format, track)


class SpeechQueue:
    """Serialise spoken frames per hearing so two voices never overlap."""

    def __init__(self, sleeper: Callable[[float], Awaitable[None]] = anyio.sleep) -> None:
        self._sleeper = sleeper
        self._locks: dict[str, anyio.Lock] = {}

    async def emit(
        self,
        session_id: str,
        send: Callable[[dict[str, Any]], Awaitable[None]],
        frame: dict[str, Any],
        *,
        text: str,
    ) -> None:
        lock = self._locks.setdefault(session_id, anyio.Lock())
        async with lock:
            await send(frame)
            await self._sleeper(_estimated_speech_seconds(text))

    def release(self, session_id: str) -> None:
        self._locks.pop(session_id, None)
