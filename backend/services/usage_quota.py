"""Durable per-user usage quotas for the open beta.

This is the middle of three cost layers. ``services/hearing_budget.py`` bounds
what a single hearing can spend; Azure budget alerts bound the account. This
module bounds how many *chargeable events* one user may start per calendar
window, which is the gap the other two leave open: a per-session budget resets
on every new session, so nothing accumulates per user.

It deliberately counts coarse events (hearing starts, document analyses) rather
than tokens, so the durable store is touched about once per hearing instead of
once per message.
"""

from __future__ import annotations

import json
import logging
import os
import threading
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Any, Protocol

import anyio
from azure.cosmos import CosmosClient, PartitionKey
from azure.cosmos.exceptions import (
    CosmosHttpResponseError,
    CosmosResourceExistsError,
    CosmosResourceNotFoundError,
)
from fastapi import HTTPException, status

from services.cloud_state import CosmosConfig, _resolve_cosmos_backend

if TYPE_CHECKING:
    # Import only for type checking: this module lives in `services/` and must
    # not take a runtime dependency on `domain/`. See `is_exempt` below for why
    # `user` is otherwise duck-typed.
    from domain.auth.dependency import AuthenticatedUser

logger = logging.getLogger("the-bench.usage_quota")

UNLIMITED_PERMISSION = "usage:unlimited"

QUOTA_ACTIONS: tuple[str, ...] = (
    "hearing",
    "documents",
    "socratic",
    "timeline",
    "opposing-brief",
    "evaluation",
)

DEFAULT_LIMITS: dict[str, int] = {
    "hearing": 40,
    "documents": 100,
    "socratic": 200,
    "timeline": 100,
    # Two LARGE calls each (draft + analysis), so tighter than `documents`.
    "opposing-brief": 30,
    # One LARGE call per finished hearing; matches the hearing limit.
    "evaluation": 40,
}


@dataclass(frozen=True)
class UsageCounter:
    action: str
    used: int
    limit: int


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


def is_exempt(user: AuthenticatedUser) -> bool:
    """True when the caller's WorkOS session grants unlimited usage.

    WorkOS only emits `permissions` for organization-scoped sessions, so a
    self-serve signup has none and is never exempt. That fail-closed default is
    intentional.
    """
    return UNLIMITED_PERMISSION in getattr(user, "permissions", ())


def limit_for(action: str) -> int:
    env_name = f"USAGE_QUOTA_{action.upper().replace('-', '_')}_LIMIT"
    return _positive_env_int(env_name, DEFAULT_LIMITS.get(action, 50))


def _window_unit() -> str:
    return os.getenv("USAGE_QUOTA_WINDOW", "").strip().lower() or "month"


def current_window_key(now: datetime | None = None) -> str:
    moment = now or datetime.now(UTC)
    if _window_unit() == "day":
        return moment.strftime("%Y-%m-%d")
    return moment.strftime("%Y-%m")


def window_resets_at(now: datetime | None = None) -> datetime:
    """Start of the next window — what the UI shows as the reset time."""
    moment = now or datetime.now(UTC)
    if _window_unit() == "day":
        day_start = moment.replace(hour=0, minute=0, second=0, microsecond=0)
        return day_start + timedelta(days=1)
    if moment.month == 12:
        return datetime(moment.year + 1, 1, 1, tzinfo=UTC)
    return datetime(moment.year, moment.month + 1, 1, tzinfo=UTC)


def window_ttl_seconds() -> int:
    """Item TTL: two windows, so a counter outlives its window but not forever."""
    return 172_800 if _window_unit() == "day" else 5_356_800


class UsageQuotaStore(Protocol):
    def consume(self, user_id: str, action: str, window: str, limit: int) -> bool:
        """Atomically increment if under *limit*. True when the caller may proceed."""
        ...

    def read(self, user_id: str, window: str) -> dict[str, int]:
        """Current counts for *window*, keyed by action."""
        ...


class LocalUsageQuotaStore:
    """Filesystem mock mirroring ``LocalCosmosUserStateStore``.

    Keeps development cloud-optional. One JSON document per user, holding every
    action/window counter, guarded by a process lock.
    """

    def __init__(self, root: Path | None = None) -> None:
        self.root = root or _local_cloud_root()
        self._lock = threading.Lock()

    def consume(self, user_id: str, action: str, window: str, limit: int) -> bool:
        if limit <= 0:
            return False
        key = f"{action}:{window}"
        with self._lock:
            document = self._load(user_id)
            counts: dict[str, int] = document.setdefault("counts", {})
            current = int(counts.get(key, 0))
            if current >= limit:
                return False
            counts[key] = current + 1
            self._save(user_id, document)
            return True

    def read(self, user_id: str, window: str) -> dict[str, int]:
        with self._lock:
            counts = self._load(user_id).get("counts", {})
        suffix = f":{window}"
        return {
            key[: -len(suffix)]: int(value) for key, value in counts.items() if key.endswith(suffix)
        }

    def _load(self, user_id: str) -> dict:
        path = self._document_path(user_id)
        if not path.exists():
            return {"id": user_id, "userId": user_id, "kind": "usage-quota", "counts": {}}
        return json.loads(path.read_text(encoding="utf-8"))

    def _save(self, user_id: str, document: dict) -> None:
        document["updatedAt"] = datetime.now(UTC).isoformat()
        path = self._document_path(user_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")

    def _container_dir(self) -> Path:
        return self.root / "usage-quota"

    def _document_path(self, user_id: str) -> Path:
        safe = "".join(char if char.isalnum() or char in "-_" else "_" for char in user_id)
        return self._container_dir() / f"{safe}.json"


def _local_cloud_root() -> Path:
    return Path(
        os.getenv(
            "LOCAL_CLOUD_STATE_DIR",
            str(Path(__file__).resolve().parent.parent / ".local_cloud"),
        )
    )


def _quota_document_id(action: str, window: str) -> str:
    return f"usage:{action}:{window}"


class CosmosUsageQuotaStore:
    """Counters as a new ``kind`` in the existing ``user-state`` container.

    Reusing that container is deliberate: its documents already carry a ``kind``
    discriminator and partition on ``/userId``, so a quota counter lands in the
    same logical partition as the user's own state. No new container, no new
    env var, no infrastructure change.
    """

    def __init__(self, config: CosmosConfig | None = None) -> None:
        self.config = config or CosmosConfig.from_env()
        self._container: Any | None = None

    def consume(self, user_id: str, action: str, window: str, limit: int) -> bool:
        # Guard before any I/O: a non-positive limit must never fall through to
        # the create path, which would otherwise mint a document with count=1
        # and hand out an allowance disabled. Note this is unreachable via env
        # config -- `_positive_env_int` (the only path from `limit_for`) falls
        # back to the default for any value <= 0, matching `rate_limits.py`'s
        # convention. This guard exists as defense-in-depth for callers that
        # pass a `limit` computed programmatically rather than through
        # `limit_for`.
        if limit <= 0:
            return False

        container = self._get_container()
        document_id = _quota_document_id(action, window)

        try:
            return self._guarded_increment(container, user_id, document_id, limit)
        except CosmosResourceNotFoundError:
            pass

        # First use in this window.
        try:
            container.create_item(
                {
                    "id": document_id,
                    "userId": user_id,
                    "kind": "usage-quota",
                    "action": action,
                    "window": window,
                    "count": 1,
                    "updatedAt": datetime.now(UTC).isoformat(),
                    # Per-item TTL. Only takes effect if the container's
                    # defaultTtl is enabled (see Step 5) — harmless otherwise.
                    "ttl": window_ttl_seconds(),
                }
            )
            return True
        except CosmosResourceExistsError:
            # A concurrent request created it first; the guarded patch is now
            # the correct operation and is still race-free.
            return self._guarded_increment(container, user_id, document_id, limit)

    def _guarded_increment(
        self, container: Any, user_id: str, document_id: str, limit: int
    ) -> bool:
        try:
            container.patch_item(
                item=document_id,
                partition_key=user_id,
                patch_operations=[{"op": "incr", "path": "/count", "value": 1}],
                # `limit` is coerced to int at the call boundary, so this
                # interpolation cannot carry arbitrary text into the predicate.
                filter_predicate=f"FROM c WHERE c.count < {int(limit)}",
            )
            return True
        except CosmosResourceNotFoundError:
            raise
        except CosmosHttpResponseError as exc:
            # The SDK may surface a failed filter_predicate as either
            # CosmosAccessConditionFailedError or a bare 412; check the code.
            if exc.status_code == 412:
                return False
            raise

    def read(self, user_id: str, window: str) -> dict[str, int]:
        container = self._get_container()
        items = container.query_items(
            query=(
                'SELECT c.action, c["count"] AS used FROM c '
                "WHERE c.kind = 'usage-quota' AND c.window = @window"
            ),
            parameters=[{"name": "@window", "value": window}],
            partition_key=user_id,
        )
        return {item["action"]: int(item["used"]) for item in items}

    def _get_container(self) -> Any:
        if self._container is None:
            client = CosmosClient(self.config.endpoint, credential=self.config.key)
            database: Any = client.create_database_if_not_exists(self.config.database)
            self._container = database.create_container_if_not_exists(
                id=self.config.container,
                partition_key=PartitionKey(path="/userId"),
            )
        return self._container


_STORE_LOCK = threading.Lock()
_STORE: UsageQuotaStore | None = None


def get_usage_store() -> UsageQuotaStore:
    """Select the quota store, mirroring how cloud_state picks its backend."""
    global _STORE
    with _STORE_LOCK:
        if _STORE is None:
            if _resolve_cosmos_backend() == "azure":
                _STORE = CosmosUsageQuotaStore()
            else:
                _STORE = LocalUsageQuotaStore()
        return _STORE


def reset_usage_store() -> None:
    """Drop the cached store. Test seam; also useful after a config change."""
    global _STORE
    with _STORE_LOCK:
        _STORE = None


def _fail_open(user: AuthenticatedUser, action: str) -> bool:
    # Fail open. A transient store fault must not take down every hearing;
    # Azure budget alerts remain the authoritative spend backstop. Alert on
    # this warning — a sustained outage leaves the quota unenforced.
    logger.warning(
        "[usage] quota store unavailable for %s/%s — failing open",
        getattr(user, "id", "?"),
        action,
        exc_info=True,
    )
    return True


def _consume(user: AuthenticatedUser, action: str) -> bool:
    if is_exempt(user):
        return True
    try:
        return get_usage_store().consume(user.id, action, current_window_key(), limit_for(action))
    except CosmosHttpResponseError as exc:
        if exc.status_code == 429:
            # Throttling is RU pressure, not an outage — and the quota counters
            # share the caller's /userId partition, so the pressure can be
            # self-induced. Denying keeps the spend ceiling intact; the caller
            # retries the paid action later. Unavailability still fails open.
            logger.warning(
                "[usage] quota store throttled for %s/%s — denying",
                getattr(user, "id", "?"),
                action,
            )
            return False
        return _fail_open(user, action)
    except Exception:
        return _fail_open(user, action)


async def check_usage_quota(user: AuthenticatedUser, action: str) -> bool:
    """Non-raising check for the WebSocket path.

    The Cosmos SDK is synchronous, so the call runs on a worker thread rather
    than blocking the event loop on the latency-visible hearing-connect path.
    """
    if _is_development():
        return True
    return await anyio.to_thread.run_sync(_consume, user, action)  # ty: ignore[unresolved-attribute]


async def enforce_usage_quota(user: AuthenticatedUser, action: str) -> None:
    """Raising check for HTTP routes."""
    if await check_usage_quota(user, action):
        return
    resets_at = window_resets_at()
    # Cap Retry-After: with the default month window the true reset can be
    # ~2,600,000 seconds away, which a client that honors the header would
    # treat as "never retry". Clamp to an hour; the real reset time is still
    # communicated via the human-readable date in `detail`.
    retry_after = min(3600, max(1, int((resets_at - datetime.now(UTC)).total_seconds())))
    raise HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=(
            f"Beta usage limit reached for this {_window_unit()} "
            f"(limit: {limit_for(action)} {action}). Resets {resets_at.date().isoformat()}."
        ),
        headers={"Retry-After": str(retry_after)},
    )


def usage_snapshot(user: AuthenticatedUser) -> tuple[bool, dict[str, int]]:
    """(is_unlimited, counts_by_action) for the current window."""
    if _is_development() or is_exempt(user):
        return True, {}
    try:
        return False, get_usage_store().read(user.id, current_window_key())
    except Exception:
        logger.warning(
            "[usage] quota store unavailable reading %s — reporting empty",
            getattr(user, "id", "?"),
            exc_info=True,
        )
        return False, {}
