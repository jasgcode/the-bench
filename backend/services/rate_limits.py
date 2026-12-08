"""Small per-process quotas for paid operations.

An in-memory limiter is a first cost and abuse boundary for a single backend
replica. Your cloud account's budgets remain the spend backstop, and running
more than one replica needs a distributed limiter.
"""

from __future__ import annotations

import math
import os
import threading
import time
from collections import defaultdict, deque
from collections.abc import Callable

from fastapi import HTTPException, status


class InMemoryRateLimiter:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, *, limit: int, window_seconds: int) -> None:
        now = self._clock()
        cutoff = now - window_seconds
        with self._lock:
            events = self._events[key]
            while events and events[0] <= cutoff:
                events.popleft()
            if len(events) >= limit:
                retry_after = max(1, math.ceil(events[0] + window_seconds - now))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Request quota exceeded; try again later",
                    headers={"Retry-After": str(retry_after)},
                )
            events.append(now)


rate_limiter = InMemoryRateLimiter()
_DEVELOPMENT_UNMETERED_ACTIONS = frozenset({"documents", "socratic", "opposing-brief"})


def _is_development() -> bool:
    return os.getenv("APP_ENV", "").strip().lower() == "development"


def _positive_env_int(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError:
        return default
    return value if value > 0 else default


def enforce_rate_limit(
    user_id: str,
    action: str,
    *,
    default_requests: int,
    default_window_seconds: int = 3600,
) -> None:
    if _is_development() and action in _DEVELOPMENT_UNMETERED_ACTIONS:
        return
    env_prefix = f"RATE_LIMIT_{action.upper().replace('-', '_')}"
    limit = _positive_env_int(f"{env_prefix}_REQUESTS", default_requests)
    window = _positive_env_int(f"{env_prefix}_WINDOW_SECONDS", default_window_seconds)
    rate_limiter.check(f"{user_id}:{action}", limit=limit, window_seconds=window)
