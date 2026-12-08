"""Tests for the temporary shared-password auth fallback (WorkOS outage cover).

The fallback is enabled only by ``TEMP_SHARED_PASSWORD`` and maps every
caller to one shared temp user. These tests run the real ``get_current_user``
/ ``authenticate_token`` paths with no live WorkOS tenant.
"""

from __future__ import annotations

import anyio
import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials

import domain.auth.dependency as dep
from domain.auth.temp_auth import (
    is_temp_auth_enabled,
    matches_temp_password,
    temp_user_id,
)

_PASSWORD = "temp-shared-secret-for-tests-only-0123456789"


def _creds(token: str) -> HTTPAuthorizationCredentials:
    return HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)


def test_temp_auth_is_disabled_by_default(monkeypatch) -> None:
    monkeypatch.delenv("TEMP_SHARED_PASSWORD", raising=False)
    assert is_temp_auth_enabled() is False
    assert matches_temp_password("anything") is False
    assert dep._try_temp_auth("anything") is None


def test_temp_auth_accepts_exact_password(monkeypatch) -> None:
    monkeypatch.setenv("TEMP_SHARED_PASSWORD", _PASSWORD)
    assert is_temp_auth_enabled() is True
    assert matches_temp_password(_PASSWORD) is True
    user = dep._try_temp_auth(_PASSWORD)
    assert user is not None
    assert user.id == temp_user_id()
    assert user.session_id == "temp-session"


def test_temp_auth_rejects_wrong_and_empty_passwords(monkeypatch) -> None:
    monkeypatch.setenv("TEMP_SHARED_PASSWORD", _PASSWORD)
    assert matches_temp_password("wrong-password") is False
    assert matches_temp_password("") is False
    assert dep._try_temp_auth("wrong-password") is None
    assert dep._try_temp_auth("") is None


def test_temp_auth_respects_custom_user_id(monkeypatch) -> None:
    monkeypatch.setenv("TEMP_SHARED_PASSWORD", _PASSWORD)
    monkeypatch.setenv("TEMP_AUTH_USER_ID", "outage-crew")
    user = dep._try_temp_auth(_PASSWORD)
    assert user is not None
    assert user.id == "outage-crew"


def test_get_current_user_accepts_temp_password_without_beta_allowlist(
    monkeypatch,
) -> None:
    monkeypatch.setenv("TEMP_SHARED_PASSWORD", _PASSWORD)
    # Even with a closed allowlist that names nobody, the temp user passes:
    # possessing the secret is the authorization during the outage.
    monkeypatch.setenv("BETA_ALLOWED_ORG_IDS", "org_somebody_else")
    monkeypatch.setenv("BETA_ALLOWED_USER_IDS", "user_somebody_else")
    user = anyio.run(dep.get_current_user, _creds(_PASSWORD))
    assert user.id == temp_user_id()


def test_get_current_user_still_rejects_unknown_bearer(monkeypatch) -> None:
    monkeypatch.setenv("TEMP_SHARED_PASSWORD", _PASSWORD)
    monkeypatch.setattr(dep, "_WORKOS_CLIENT_ID", "")
    with pytest.raises(HTTPException) as exc_info:
        anyio.run(dep.get_current_user, _creds("not-the-password"))
    assert exc_info.value.status_code == 401


def test_authenticate_token_accepts_temp_password(monkeypatch) -> None:
    monkeypatch.setenv("TEMP_SHARED_PASSWORD", _PASSWORD)
    user = anyio.run(dep.authenticate_token, _PASSWORD)
    assert user.id == temp_user_id()


def test_production_validation_passes_with_temp_auth_alone(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("TEMP_SHARED_PASSWORD", _PASSWORD)
    monkeypatch.setattr(dep, "_WORKOS_CLIENT_ID", "")
    monkeypatch.delenv("BETA_ALLOWED_ORG_IDS", raising=False)
    monkeypatch.delenv("BETA_ALLOWED_USER_IDS", raising=False)
    dep.validate_production_auth_configuration()  # must not raise


def test_workos_available_honours_explicit_values(monkeypatch) -> None:
    monkeypatch.delenv("WORKOS_AVAILABLE", raising=False)
    assert dep.is_workos_available() is True
    for raw in ("0", "false", "False", "no", "off"):
        monkeypatch.setenv("WORKOS_AVAILABLE", raw)
        assert dep.is_workos_available() is False
    for raw in ("1", "true", "yes", "on"):
        monkeypatch.setenv("WORKOS_AVAILABLE", raw)
        assert dep.is_workos_available() is True


def test_unavailable_workos_rejects_jwts_without_network(monkeypatch) -> None:
    """Fail fast with a clear message instead of hanging on an unreachable JWKS."""
    monkeypatch.setenv("WORKOS_AVAILABLE", "false")

    async def exploding_fetch() -> list[dict]:
        raise AssertionError("must not attempt a JWKS fetch while unavailable")

    monkeypatch.setattr(dep, "_fetch_jwks", exploding_fetch)
    with pytest.raises(ValueError, match="unavailable"):
        anyio.run(dep.validate_token, "any.token.here")


def test_temp_password_still_authenticates_while_workos_down(monkeypatch) -> None:
    monkeypatch.setenv("WORKOS_AVAILABLE", "false")
    monkeypatch.setenv("TEMP_SHARED_PASSWORD", _PASSWORD)
    user = anyio.run(dep.get_current_user, _creds(_PASSWORD))
    assert user.id == temp_user_id()


def test_production_refuses_unavailable_workos_without_password(monkeypatch) -> None:
    """Fail closed: flag off + no password means nobody could authenticate."""
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("WORKOS_AVAILABLE", "false")
    monkeypatch.delenv("TEMP_SHARED_PASSWORD", raising=False)
    with pytest.raises(RuntimeError, match="TEMP_SHARED_PASSWORD"):
        dep.validate_production_auth_configuration()


def test_temp_sessions_seed_locally_not_from_workos(monkeypatch) -> None:
    """Temp users are not WorkOS users: first-touch provisioning must stay offline."""
    monkeypatch.setenv("TEMP_SHARED_PASSWORD", _PASSWORD)
    temp_user = dep._try_temp_auth(_PASSWORD)
    assert temp_user is not None

    seed = dep.profile_seed_for(temp_user)
    profile = seed(temp_user.id)  # Local directory: no network, deterministic
    assert profile.id == temp_user.id


def test_workos_sessions_still_seed_from_workos(monkeypatch) -> None:
    from services.workos_directory import workos_directory

    normal = dep.AuthenticatedUser(
        id="user_1", email="u@example.test", session_id="sess_abc", org_id=None
    )
    assert dep.profile_seed_for(normal) == workos_directory.get_profile
