"""Live hearing connections: one per user, and the handle an engine acts through.

:class:`LiveHearing` is the transport's implementation of
``engine.contract.Hearing``. :class:`HearingRegistry` holds the one-live-
hearing-per-user reservation. Both are process-local, which is correct only
while the backend runs as a single instance.
"""

from __future__ import annotations

import contextlib
import logging
import threading
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, cast, get_args

from fastapi import WebSocket

from services import bench_voice
from services.hearing_budget import BudgetMetric, hearing_budget
from services.speech import SpeechQueue, synthesize_spoken
from services.tts_provider import get_tts_provider
from services.usage_quota import check_usage_quota

logger = logging.getLogger("the-bench.hearing")

speech_queue = SpeechQueue()


@dataclass
class LiveHearing:
    """One hearing connection. Engines see it as ``engine.contract.Hearing``."""

    key: str
    """``{user_id}:{hearing_id}``; every budget and voice is keyed by it."""
    hearing_id: str
    user_id: str
    user: Any
    websocket: WebSocket
    spawn: Callable[..., None]
    phase: str = "SETUP"
    recording_started_at: float | None = None
    closed: bool = False
    stt_provider: Any = None
    pcm_buffer: bytearray = field(default_factory=bytearray)

    @property
    def elapsed_recording_seconds(self) -> float:
        if self.recording_started_at is None:
            return 0.0
        return time.monotonic() - self.recording_started_at

    async def send(self, frame: dict[str, Any]) -> None:
        if self.closed:
            return
        try:
            await self.websocket.send_json(frame)
        except Exception as exc:  # the client went away; the route's loop ends next
            logger.debug("send failed for a closing hearing: %s", type(exc).__name__)
            self.closed = True

    async def speak(self, frame: dict[str, Any], *, text: str, speaker: str) -> None:
        spoken = await synthesize_spoken(self.key, _standard_voice(), text, owner=self.user_id)
        data = frame.setdefault("data", {})
        data["audio"] = spoken.audio
        data["audio_format"] = spoken.audio_format if spoken.audio else None
        data["visemes"] = spoken.visemes
        await speech_queue.emit(self.key, self.send, frame, text=text)

    def start_soon(self, fn: Callable[..., Awaitable[Any]], *args: Any) -> None:
        self.spawn(fn, *args)

    def charge(self, resource: str, amount: int = 1) -> bool:
        if resource not in get_args(BudgetMetric):
            raise ValueError(f"unknown hearing budget resource {resource!r}")
        metric = cast("BudgetMetric", resource)
        return hearing_budget.consume(self.key, metric, amount, owner=self.user_id)

    async def check_quota(self, action: str) -> bool:
        return await check_usage_quota(self.user, action)


def _standard_voice() -> Any:
    try:
        return get_tts_provider()
    except Exception as exc:
        logger.warning("TTS provider unavailable; the bench speaks as text: %s", exc)
        return _Silent()


class _Silent:
    audio_format = "none"

    async def synthesize(self, text: str, voice: str | None = None) -> str:
        return ""


class HearingRegistry:
    """The one-live-hearing-per-user reservation.

    A reservation with no live socket that is older than the grace window
    belongs to a handler that died, or to the previous connection of a
    hearing being retried; a new dial may take it over. A hearing that is
    really running keeps its slot.
    """

    RECLAIM_GRACE_SECONDS = 15.0

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._owner: dict[str, str] = {}  # key -> user
        self._reserved_at: dict[str, float] = {}
        self.live: dict[str, LiveHearing] = {}

    def try_reserve(self, user_id: str, key: str) -> bool:
        with self._lock:
            held = [k for k, owner in self._owner.items() if owner == user_id]
            now = time.monotonic()
            for k in held:
                fresh = now - self._reserved_at.get(k, 0.0) <= self.RECLAIM_GRACE_SECONDS
                if k in self.live or fresh:
                    return False
            for k in held:
                self._drop_locked(k)
            self._owner[key] = user_id
            self._reserved_at[key] = now
            return True

    def attach(self, hearing: LiveHearing) -> None:
        self.live[hearing.key] = hearing

    def release(self, key: str) -> None:
        hearing = self.live.get(key)
        if hearing is not None:
            hearing.closed = True
            stop = getattr(hearing.stt_provider, "stop_session", None)
            if callable(stop):
                with contextlib.suppress(Exception):
                    stop(key)
        bench_voice.release(key)
        speech_queue.release(key)
        with self._lock:
            self._drop_locked(key)

    def _drop_locked(self, key: str) -> None:
        self.live.pop(key, None)
        self._owner.pop(key, None)
        self._reserved_at.pop(key, None)


hearings = HearingRegistry()
