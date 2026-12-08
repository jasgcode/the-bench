"""Temporary shared-password auth fallback for a WorkOS outage.

Enabled only when ``TEMP_SHARED_PASSWORD`` is set to a non-empty value.
All sharers map to a single ``AuthenticatedUser`` (see ``dependency.py``),
so this is one shared workspace — not per-user identity. Keep it short-lived:

1. Generate a long random value, e.g. ``python3 -c
   "import secrets; print(secrets.token_urlsafe(32))"``.
2. Set it as ``TEMP_SHARED_PASSWORD`` (env / secret store — never git).
3. Unset it and restart the backend to revoke; then delete the temp-user
   docs (local ``.local_cloud`` files and/or Cosmos ``temp-user`` records).

The secret itself is never logged.
"""

from __future__ import annotations

import os
import secrets

TEMP_PASSWORD_ENV = "TEMP_SHARED_PASSWORD"
TEMP_USER_ID_ENV = "TEMP_AUTH_USER_ID"

DEFAULT_TEMP_USER_ID = "temp-user"

# Marker session id stamped on the shared outage user. Never a real WorkOS
# `sid`; lets profile seeding tell temp sessions apart from WorkOS ones.
TEMP_SESSION_ID = "temp-session"


def _raw_password() -> str:
    return os.getenv(TEMP_PASSWORD_ENV, "")


def is_temp_auth_enabled() -> bool:
    """True only when a non-empty shared password is configured."""
    return bool(_raw_password().strip())


def temp_user_id() -> str:
    """The single user id all temp-authenticated callers share."""
    return os.getenv(TEMP_USER_ID_ENV, "").strip() or DEFAULT_TEMP_USER_ID


def matches_temp_password(token: str) -> bool:
    """Constant-time check of a presented bearer value against the shared secret."""
    if not token:
        return False
    password = _raw_password()
    if not password.strip():
        return False
    return secrets.compare_digest(token, password)


def is_temp_session(session_id: str | None) -> bool:
    """True for the shared outage session marker (a plain constant, not a secret)."""
    return session_id == TEMP_SESSION_ID
