"""Authoritative user-profile lookup from WorkOS.

Mirrors the `cloud_state` real/local split: `WorkOSUserDirectory` calls the WorkOS
Management API with the server-only `WORKOS_API_KEY`; `LocalWorkOSUserDirectory`
returns a deterministic mock so tests/offline dev work with no network. Selected
by config — set the real one to "production-shaped" by just having the key set.

Used as the seed factory when a user-state record is first provisioned, so the
persisted email/name come from the identity source of truth (unspoofable by the
client) rather than from request bodies.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from services.cloud_state import (
    DEFAULT_USER,
    PLAN_LABELS,
    CurrentUser,
    compute_initials,
    normalize_user,
)

logger = logging.getLogger("the-bench.workos")


class WorkOSDirectoryUnavailableError(RuntimeError):
    """The authoritative production identity directory could not be read."""


def _is_production() -> bool:
    return os.getenv("APP_ENV", "").strip().lower() == "production"


class UserDirectory(Protocol):
    def get_profile(self, user_id: str) -> CurrentUser: ...


@dataclass(frozen=True)
class WorkOSConfig:
    api_key: str
    api_hostname: str = "api.workos.com"

    @classmethod
    def from_env(cls) -> WorkOSConfig:
        return cls(
            api_key=os.getenv("WORKOS_API_KEY", "").strip(),
            api_hostname=os.getenv("WORKOS_API_HOSTNAME", "api.workos.com").strip(),
        )

    def is_configured(self) -> bool:
        return bool(self.api_key)


def _profile_from_workos(data: dict[str, Any], user_id: str) -> CurrentUser:
    first = (data.get("first_name") or "").strip()
    last = (data.get("last_name") or "").strip()
    email = (data.get("email") or "").strip()
    name = f"{first} {last}".strip() or email or "Counsel"
    return normalize_user(
        CurrentUser(
            id=user_id,
            email=email,
            displayName=name,
            initials=compute_initials(name),
            plan=DEFAULT_USER.plan,
            planLabel=PLAN_LABELS[DEFAULT_USER.plan],
            joinedAt=str(data.get("created_at") or DEFAULT_USER.joined_at),
        )
    )


class WorkOSUserDirectory:
    """Real adapter: GET /user_management/users/{id} on the WorkOS API."""

    def __init__(self, config: WorkOSConfig | None = None) -> None:
        self.config = config or WorkOSConfig.from_env()

    def get_profile(self, user_id: str) -> CurrentUser:
        try:
            resp = httpx.get(
                f"https://{self.config.api_hostname}/user_management/users/{user_id}",
                headers={"Authorization": f"Bearer {self.config.api_key}"},
                timeout=10,
            )
            resp.raise_for_status()
            return _profile_from_workos(resp.json(), user_id)
        except Exception as exc:
            if _is_production():
                logger.warning("WorkOS profile fetch failed for %s", user_id)
                raise WorkOSDirectoryUnavailableError(
                    "The identity directory is temporarily unavailable"
                ) from exc
            logger.warning("WorkOS profile fetch failed for %s: %s — seeding default", user_id, exc)
            return DEFAULT_USER.model_copy(update={"id": user_id})


class LocalWorkOSUserDirectory:
    """Mock adapter: a stable, non-placeholder profile derived from the user id."""

    def get_profile(self, user_id: str) -> CurrentUser:
        name = "Local Counsel"
        return normalize_user(
            CurrentUser(
                id=user_id,
                email=f"{user_id}@local.test",
                displayName=name,
                initials=compute_initials(name),
                plan=DEFAULT_USER.plan,
                planLabel=PLAN_LABELS[DEFAULT_USER.plan],
                joinedAt=DEFAULT_USER.joined_at,
            )
        )


def _use_real_workos() -> bool:
    forced = os.getenv("WORKOS_DIRECTORY_BACKEND", "").strip().lower()
    if forced in {"local", "mock"}:
        return False
    if forced in {"workos", "real", "cloud"}:
        return True
    return WorkOSConfig.from_env().is_configured()


def validate_production_workos_directory_configuration() -> None:
    if not _is_production():
        return
    forced = os.getenv("WORKOS_DIRECTORY_BACKEND", "").strip().lower()
    if forced in {"local", "mock"} or not WorkOSConfig.from_env().is_configured():
        raise RuntimeError(
            "Production WorkOS directory requires WORKOS_API_KEY and must not use local/mock"
        )


workos_directory: UserDirectory = (
    WorkOSUserDirectory() if _use_real_workos() else LocalWorkOSUserDirectory()
)
