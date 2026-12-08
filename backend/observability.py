"""Logging for the ``the-bench`` logger family.

``BENCH_TRACE=1`` attaches a readable handler at INFO; ``LOG_LEVEL``
sets the level either way. Logs carry ids, sizes, counts and status, never
brief, transcript or model text.
"""

from __future__ import annotations

import logging
import os

_FAMILY = "the-bench"
_HANDLER = "bench-trace"


def trace_enabled() -> bool:
    return os.getenv("BENCH_TRACE", "").strip().lower() in {"1", "true", "yes", "on"}


def configure_logging() -> None:
    """Idempotent. Applies ``BENCH_TRACE`` and ``LOG_LEVEL`` to the family."""
    family = logging.getLogger(_FAMILY)
    level_name = os.getenv("LOG_LEVEL", "").strip().upper()
    explicit = getattr(logging, level_name, None) if level_name else None
    if trace_enabled():
        family.setLevel(min(logging.INFO, explicit) if isinstance(explicit, int) else logging.INFO)
        if not any(h.get_name() == _HANDLER for h in family.handlers):
            handler = logging.StreamHandler()
            handler.setFormatter(logging.Formatter("%(asctime)s %(name)s %(message)s"))
            handler.set_name(_HANDLER)
            family.addHandler(handler)
        family.propagate = False
    elif isinstance(explicit, int):
        family.setLevel(explicit)
