"""Cumulative, process-local hearing budgets for the single-replica alpha."""

from __future__ import annotations

import logging
import os
import threading
import time
from dataclasses import dataclass, field
from typing import Literal

logger = logging.getLogger("the-bench.hearing_budget")

BudgetMetric = Literal[
    "messages",
    "transcript_chars",
    "audio_bytes",
    "analysis_calls",
    "analysis_input_chars",
    "evaluation_calls",
    "tts_chars",
]


def _positive_int(name: str, default: int) -> int:
    try:
        value = int(os.getenv(name, "").strip() or default)
    except ValueError:
        return default
    return value if value > 0 else default


@dataclass(frozen=True)
class HearingBudgetLimits:
    messages: int = 600
    transcript_chars: int = 60_000
    audio_bytes: int = 100_000_000
    analysis_calls: int = 240
    analysis_input_chars: int = 1_000_000
    # The end-of-hearing evaluation draws on its own allowance, so a hearing
    # whose live analysis ran out can still be scored. Its input is bounded by
    # the end_hearing frame and the transcript budget, so a call count is enough.
    evaluation_calls: int = 3
    tts_chars: int = 20_000
    ttl_seconds: int = 7_200

    @classmethod
    def from_env(cls) -> HearingBudgetLimits:
        return cls(
            messages=_positive_int("HEARING_MAX_MESSAGES", 600),
            transcript_chars=_positive_int("HEARING_MAX_TRANSCRIPT_CHARS", 60_000),
            audio_bytes=_positive_int("HEARING_MAX_AUDIO_BYTES", 100_000_000),
            analysis_calls=_positive_int("HEARING_MAX_ANALYSIS_CALLS", 240),
            analysis_input_chars=_positive_int("HEARING_MAX_ANALYSIS_INPUT_CHARS", 1_000_000),
            evaluation_calls=_positive_int("HEARING_MAX_EVALUATION_CALLS", 3),
            tts_chars=_positive_int("HEARING_MAX_TTS_CHARS", 20_000),
            ttl_seconds=_positive_int("HEARING_BUDGET_TTL_SECONDS", 7_200),
        )


@dataclass
class _Usage:
    values: dict[BudgetMetric, int] = field(default_factory=dict)
    last_active: float = field(default_factory=time.monotonic)


class HearingBudgetRegistry:
    """Spend ceilings keyed by the stable ``user:hearing`` composite.

    Eviction never lets one user reset another user's budget: each owner may
    only hold ``max_sessions_per_user`` entries and evicts its own oldest
    beyond that. The global ``max_sessions`` cap is memory safety for genuine
    multi-tenant pressure; it logs a WARNING when it has to reclaim an entry
    the current caller does not own.
    """

    def __init__(
        self,
        limits: HearingBudgetLimits | None = None,
        *,
        max_sessions: int = 2048,
        max_sessions_per_user: int = 32,
    ) -> None:
        self.limits = limits or HearingBudgetLimits.from_env()
        self.max_sessions = max_sessions
        self.max_sessions_per_user = max_sessions_per_user
        self._usage: dict[str, _Usage] = {}
        self._owners: dict[str, str] = {}
        self._lock = threading.Lock()

    def consume(
        self,
        session_id: str,
        metric: BudgetMetric,
        amount: int = 1,
        *,
        owner: str,
    ) -> bool:
        if amount < 0:
            raise ValueError("budget amount must not be negative")
        if not owner:
            raise ValueError("budget owner is required")
        now = time.monotonic()
        with self._lock:
            self._prune(now)
            usage = self._usage.setdefault(session_id, _Usage(last_active=now))
            self._owners[session_id] = owner
            current = usage.values.get(metric, 0)
            limit = getattr(self.limits, metric)
            if current + amount > limit:
                usage.last_active = now
                return False
            usage.values[metric] = current + amount
            usage.last_active = now
            self._evict(owner, session_id)
            return True

    def _evict(self, owner: str, current_key: str) -> None:
        owned = [key for key, entry_owner in self._owners.items() if entry_owner == owner]
        if len(owned) > self.max_sessions_per_user:
            oldest = min(owned, key=lambda key: self._usage[key].last_active)
            if oldest != current_key:
                self._drop(oldest)
        if len(self._usage) > self.max_sessions:
            candidates = [key for key in self._usage if key != current_key]
            if candidates:
                oldest = min(candidates, key=lambda key: self._usage[key].last_active)
                if self._owners.get(oldest) != owner:
                    logger.warning(
                        "[hearing_budget] global cap reached — reclaiming entry owned by %s",
                        self._owners.get(oldest, "?"),
                    )
                self._drop(oldest)

    def _drop(self, session_id: str) -> None:
        self._usage.pop(session_id, None)
        self._owners.pop(session_id, None)

    def _prune(self, now: float) -> None:
        cutoff = now - self.limits.ttl_seconds
        expired = [key for key, usage in self._usage.items() if usage.last_active < cutoff]
        for key in expired:
            self._drop(key)


hearing_budget = HearingBudgetRegistry()

_VOICE_LOCK = threading.Lock()
_VOICE_UNMOUNTED: set[str] = set()
"""Hearings whose bench voice is unmounted: text flows, audio stays off."""


def voice_unmounted(session_id: str) -> bool:
    """True once this hearing's voice unmounted through exhaustion or failure."""
    with _VOICE_LOCK:
        return session_id in _VOICE_UNMOUNTED


def reset_voice_unmounted_for_tests() -> None:
    """Clear the unmounted set. Tests only; the live path never remounts."""
    with _VOICE_LOCK:
        _VOICE_UNMOUNTED.clear()


def _unmount_voice(session_id: str) -> None:
    with _VOICE_LOCK:
        _VOICE_UNMOUNTED.add(session_id)


async def synthesize_with_budget(
    session_id: str,
    provider,
    text: str,
    *,
    voice: str | None = None,
    owner: str,
) -> str:
    """Audio only; see :func:`synthesize_track_with_budget`. Never raises."""
    audio, _ = await synthesize_track_with_budget(
        session_id, provider, text, voice=voice, owner=owner
    )
    return audio


async def synthesize_track_with_budget(
    session_id: str,
    provider,
    text: str,
    *,
    voice: str | None = None,
    owner: str,
) -> tuple[str, list[tuple[int, int]]]:
    """Synthesize, degrading to text-only when the voice is gone. Never raises.

    Returns ``(audio_b64, visemes)``; the viseme track is empty for providers
    that emit none. A spent TTS allowance *unmounts* the hearing's voice, and
    a failing provider does the same: the first failure returns ``""`` and
    every later call short-circuits without touching the budget or the
    provider, so call sites neither branch on the budget nor catch provider
    errors. Logs carry lengths only, never the spoken text.
    """
    if voice_unmounted(session_id):
        return "", []
    if not hearing_budget.consume(session_id, "tts_chars", len(text), owner=owner):
        _unmount_voice(session_id)
        logger.info(
            "[hearing_budget] TTS allowance spent; voice unmounted (%d chars)",
            len(text),
        )
        return "", []
    try:
        with_visemes = getattr(provider, "synthesize_with_visemes", None)
        if with_visemes is None:
            return await provider.synthesize(text, voice=voice), []
        audio, visemes = await with_visemes(text, voice=voice)
        return audio, (list(visemes) if audio else [])
    except Exception as exc:
        _unmount_voice(session_id)
        logger.warning(
            "[hearing_budget] TTS provider failed; voice unmounted (%d chars): %s",
            len(text),
            exc,
        )
        return "", []
