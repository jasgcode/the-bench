"""FastAPI dependency that validates a WorkOS session JWT from the Authorization header.

Usage
-----
Add ``Depends(get_current_user)`` to any route that requires authentication.
The dependency returns an ``AuthenticatedUser`` on success, or raises a 401.

For WebSocket endpoints call ``await authenticate_token(token_string)``.

The JWKS endpoint is cached in-process for one hour.

Temporary outage fallback: while ``TEMP_SHARED_PASSWORD`` is set, the exact
password value is also accepted as a Bearer [REDACTED] and maps to one shared temp user
(see ``temp_auth.py``). Unset it to revoke.
"""

from __future__ import annotations

import logging
import os
import time
from contextlib import suppress
from dataclasses import dataclass
from typing import cast

import httpx
import jwt
import jwt.algorithms
from anyio.to_thread import run_sync
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .temp_auth import (
    TEMP_SESSION_ID,
    is_temp_auth_enabled,
    is_temp_session,
    matches_temp_password,
    temp_user_id,
)

logger = logging.getLogger("the-bench.auth")

_JWKS_CACHE: list[dict] | None = None
_JWKS_CACHE_AT = 0.0
_JWKS_CACHE_TTL = 3600.0
_TEMP_USE_LOGGED = False

_WORKOS_CLIENT_ID = os.getenv("WORKOS_CLIENT_ID", "").strip()
# WorkOS AuthKit access tokens carry no `aud` claim, so we trust-anchor on the
# per-client JWKS (signing keys scoped to this client_id) and verify the issuer.
# AuthKit scopes the issuer per client: https://api.workos.com/user_management/{client_id}.
# Override `WORKOS_ISSUER` only for a custom auth domain.
_WORKOS_ISSUER = (
    os.getenv("WORKOS_ISSUER", "").strip()
    or f"https://api.workos.com/user_management/{_WORKOS_CLIENT_ID}"
)
_JWKS_URL = f"https://api.workos.com/sso/jwks/{_WORKOS_CLIENT_ID}"

_bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class AuthenticatedUser:
    id: str
    email: str
    session_id: str
    org_id: str | None
    # WorkOS emits `role`/`permissions` only for organization-scoped sessions.
    # Empty defaults are deliberate: an org-less self-serve signup gets no
    # permissions and therefore falls into the limited quota bucket.
    role: str | None = None
    permissions: tuple[str, ...] = ()


def _csv_env(name: str) -> set[str]:
    return {value.strip() for value in os.getenv(name, "").split(",") if value.strip()}


def _is_production() -> bool:
    return os.getenv("APP_ENV", "").strip().lower() == "production"


def is_workos_available() -> bool:
    """Operator kill-switch for the WorkOS path (``WORKOS_AVAILABLE`` in `.env`).

    Defaults to available when unset. Set to `0`/`false`/`no`/`off` while
    their side is down: JWT validation then fails fast instead of hanging on
    an unreachable JWKS, and only the temporary shared password authenticates.
    """
    raw = os.getenv("WORKOS_AVAILABLE", "").strip().lower()
    if not raw:
        return True
    return raw in {"1", "true", "yes", "on"}


def _try_temp_auth(token: str) -> AuthenticatedUser | None:
    """Return the shared temp user when the bearer value matches the secret.

    Intentionally bypasses the beta allowlist: possessing the secret *is* the
    authorization while the WorkOS outage lasts. Never logs the secret.
    """
    if not matches_temp_password(token):
        return None
    global _TEMP_USE_LOGGED
    user_id = temp_user_id()
    if not _TEMP_USE_LOGGED:
        _TEMP_USE_LOGGED = True
        logger.warning(
            "Temporary shared-password auth in use (user id=%r). "
            "Remove TEMP_SHARED_PASSWORD as soon as WorkOS recovers.",
            user_id,
        )
    return AuthenticatedUser(
        id=user_id,
        email=f"{user_id}@temp.local",
        session_id=TEMP_SESSION_ID,
        org_id=None,
    )


def profile_seed_for(user: AuthenticatedUser):
    """First-touch profile seed for ``get_user_state``.

    Temp outage sessions are not WorkOS users, so asking the WorkOS directory
    for their profile is meaningless — and in production it 503s while the
    outage lasts. They seed from the local directory instead (deterministic,
    offline, approved by default). Everyone else seeds from WorkOS as before.
    """
    # Imported here like the callers below: services.cloud_state pulls in the
    # Azure adapters, and the auth module loads during app startup.
    from services.workos_directory import LocalWorkOSUserDirectory, workos_directory

    if is_temp_session(user.session_id):
        return LocalWorkOSUserDirectory().get_profile
    return workos_directory.get_profile


def validate_production_auth_configuration() -> None:
    if not _is_production():
        return
    if is_temp_auth_enabled():
        logger.warning(
            "TEMP_SHARED_PASSWORD is set — temporary shared auth is ENABLED in "
            "production. All sharers share one workspace. Remove it as soon as "
            "WorkOS recovers."
        )
        return
    if not is_workos_available() and not is_temp_auth_enabled():
        raise RuntimeError(
            "WORKOS_AVAILABLE=false requires TEMP_SHARED_PASSWORD in production, "
            "or no one can authenticate"
        )
    if not _WORKOS_CLIENT_ID:
        raise RuntimeError("WORKOS_CLIENT_ID is required when APP_ENV=production")


def authorize_waitlist_access(user: AuthenticatedUser, *, approved: bool) -> AuthenticatedUser:
    """Admission is WorkOS's decision; this only honours an explicit revocation.

    AuthKit's waitlist replaces the signup form, and an unapproved entry is not a
    WorkOS user — it never receives a session, so it cannot reach this code at
    all. Anything presenting a valid JWT has already been admitted, whether
    through the waitlist, an invitation, or verified-domain provisioning.

    So there is no app-side approval queue to satisfy and nothing to auto-approve
    against: profiles are created approved. What remains is the ability to lock a
    specific account out without a round trip to WorkOS, by setting `approved`
    False on its stored profile.
    """
    if approved:
        return user
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="This account's access has been suspended.",
    )


def authorize_beta_access(user: AuthenticatedUser) -> AuthenticatedUser:
    allowed_orgs = _csv_env("BETA_ALLOWED_ORG_IDS")
    allowed_users = _csv_env("BETA_ALLOWED_USER_IDS")
    if not allowed_orgs and not allowed_users:
        # No allowlist configured means this layer is *absent*, not closed. The
        # alpha admits people through a self-serve waitlist, so the gate that
        # matters is `approved` on the user's profile, enforced by
        # `get_approved_user` on every route that spends paid capacity. Failing
        # closed here would 403 every authenticated request, including the
        # signup and waitlist views that exist to onboard people.
        return user
    if user.id in allowed_users or (user.org_id is not None and user.org_id in allowed_orgs):
        return user
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="This account is not on the allowlist",
    )


def invalidate_jwks_cache() -> None:
    global _JWKS_CACHE, _JWKS_CACHE_AT
    _JWKS_CACHE = None
    _JWKS_CACHE_AT = 0.0


async def _fetch_jwks() -> list[dict]:
    global _JWKS_CACHE, _JWKS_CACHE_AT
    now = time.monotonic()

    if _JWKS_CACHE is not None and (now - _JWKS_CACHE_AT) < _JWKS_CACHE_TTL:
        return _JWKS_CACHE

    if not _WORKOS_CLIENT_ID:
        logger.warning("WORKOS_CLIENT_ID not set — auth unavailable")
        return []

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(_JWKS_URL)
            resp.raise_for_status()
            keys: list[dict] = resp.json().get("keys", [])
            _JWKS_CACHE = keys
            _JWKS_CACHE_AT = now
            return keys
    except Exception as exc:
        logger.warning("Failed to fetch WorkOS JWKS: %s", exc)
        return []


async def validate_token(token: str) -> AuthenticatedUser:
    """Validate a WorkOS session JWT and return the authenticated user."""
    if not is_workos_available():
        raise ValueError("WorkOS authentication is unavailable (WORKOS_AVAILABLE=false)")
    if not _WORKOS_CLIENT_ID:
        raise ValueError("WorkOS is not configured")

    keys = await _fetch_jwks()
    if not keys:
        raise RuntimeError("Auth service unavailable")

    try:
        unverified = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise ValueError(f"Invalid token format: {exc}") from exc

    kid = unverified.get("kid")
    if not kid:
        raise ValueError("Token missing key id")

    jwk = _find_jwk(kid, keys)
    if jwk is None:
        raise ValueError("Unknown signing key")

    rsa_key = jwt.algorithms.RSAAlgorithm.from_jwk(jwk)

    try:
        payload = jwt.decode(
            token,
            cast("RSAPublicKey", rsa_key),
            algorithms=["RS256"],
            issuer=_WORKOS_ISSUER,
            options={
                "verify_exp": True,
                "verify_aud": False,
                "require": ["exp", "sub", "sid"],
            },
        )
    except jwt.ExpiredSignatureError:
        raise ValueError("Token expired") from None
    except jwt.PyJWTError as exc:
        # Diagnostic: surface what the token actually claims vs. what we expect,
        # so an iss/aud mismatch is visible in the logs instead of a bare 401.
        with suppress(Exception):
            unverified = jwt.decode(token, options={"verify_signature": False})
            logger.warning(
                "JWT validation failed (%s): token iss=%r aud=%r — expected iss=%r",
                exc,
                unverified.get("iss"),
                unverified.get("aud"),
                _WORKOS_ISSUER,
            )
        raise ValueError(f"Token validation failed: {exc}") from exc

    raw_permissions = payload.get("permissions") or []
    return AuthenticatedUser(
        id=payload.get("sub", ""),
        email=payload.get("email", ""),
        session_id=payload.get("sid", ""),
        org_id=payload.get("org_id"),
        role=payload.get("role"),
        permissions=tuple(str(item) for item in raw_permissions),
    )


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),  # noqa: B008
) -> AuthenticatedUser:
    """FastAPI dependency for HTTP routes.

    Accepts the temporary shared password as a Bearer [REDACTED] while
    ``TEMP_SHARED_PASSWORD`` is set (outage fallback); otherwise WorkOS JWT.
    """
    if credentials is None:
        logger.warning("Auth rejected: no Bearer credentials on request")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization header",
        )
    temp_user = _try_temp_auth(credentials.credentials)
    if temp_user is not None:
        return temp_user
    try:
        return authorize_beta_access(await validate_token(credentials.credentials))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        ) from exc
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc


async def get_approved_user(
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> AuthenticatedUser:
    """Authenticated user who has cleared the waitlist.

    Every route that spends paid capacity on a hearing must depend on this, not
    on ``get_current_user``: a waitlisted account is blocked in the UI but can
    still call the API directly.
    """
    # Imported here: services.cloud_state pulls in the Azure adapters, and the
    # auth module is imported during app startup before those are configured.
    from services.cloud_state import get_user_state
    from services.workos_directory import WorkOSDirectoryUnavailableError

    try:
        profile = await run_sync(
            get_user_state,
            user.id,
            profile_seed_for(user),
        )
    except WorkOSDirectoryUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    return authorize_waitlist_access(user, approved=profile.user.approved)


async def authenticate_token(token: str) -> AuthenticatedUser:
    """Validate a WorkOS session JWT from a raw token string (WebSocket, etc.).

    Also accepts the temporary shared password while it is configured.
    """
    temp_user = _try_temp_auth(token)
    if temp_user is not None:
        return temp_user
    try:
        return authorize_beta_access(await validate_token(token))
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        ) from exc


def _find_jwk(kid: str, keys: list[dict]) -> dict | None:
    for key in keys:
        if key.get("kid") == kid:
            return key
    return None
