"""Pick the engine at boot.

``BENCH_ENGINE`` names it, one of:

* ``demo`` — the scripted engine in ``engine/demo``.
* an entry point in the ``the_bench.engines`` group, which is how an engine
  package installed into this environment announces itself;
* ``package.module:factory`` — a callable returning an :class:`Engine`.

Unset means ``demo`` in development and a refusal to start in production. A
production deployment that forgot its engine would otherwise serve the demo
bench to real users and report itself healthy.
"""

from __future__ import annotations

import importlib
import logging
import os
from importlib.metadata import entry_points

from engine.contract import Engine

logger = logging.getLogger("the-bench.engine")

ENTRY_POINT_GROUP = "the_bench.engines"


def _is_production() -> bool:
    return os.getenv("APP_ENV", "").strip().lower() == "production"


def _resolve(spec: str) -> Engine:
    if spec == "demo":
        from engine.demo import DemoEngine

        return DemoEngine()
    if ":" in spec:
        module_name, _, attr = spec.partition(":")
        factory = getattr(importlib.import_module(module_name), attr)
    else:
        matches = entry_points(group=ENTRY_POINT_GROUP, name=spec)
        if not matches:
            installed = sorted(ep.name for ep in entry_points(group=ENTRY_POINT_GROUP))
            raise RuntimeError(
                f"BENCH_ENGINE={spec!r} is not an installed engine "
                f"(installed: {', '.join(installed) or 'none'}; built in: demo)"
            )
        factory = next(iter(matches)).load()
    engine = factory() if callable(factory) and not isinstance(factory, Engine) else factory
    if not isinstance(engine, Engine):
        raise RuntimeError(f"BENCH_ENGINE={spec!r} did not produce an Engine")
    return engine


_engine: Engine | None = None


def get_engine() -> Engine:
    """The process's engine, resolved on first use. Raises if ``BENCH_ENGINE`` is unusable."""
    global _engine
    if _engine is None:
        spec = os.getenv("BENCH_ENGINE", "").strip()
        if not spec:
            if _is_production():
                raise RuntimeError(
                    "Production requires BENCH_ENGINE (set it to 'demo' deliberately)"
                )
            spec = "demo"
        _engine = _resolve(spec)
        logger.info("[engine] %s (%s)", _engine.status().name, spec)
    return _engine


def set_engine(engine: Engine | None) -> None:
    """Replace the engine, or clear it so the next call resolves again. For tests."""
    global _engine
    _engine = engine
