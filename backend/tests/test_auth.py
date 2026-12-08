"""Validation tests for WorkOS JWT auth (iss-based, no audience claim).

Mints RS256 tokens with a throwaway key, exposes its public half as a JWK, and
monkeypatches the JWKS fetch so `validate_token` runs its real decode path
offline — proving a well-formed AuthKit-style token is accepted and malformed /
expired / wrong-issuer tokens are rejected, without a live WorkOS tenant.
"""

from __future__ import annotations

import json
import time

import anyio
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt.algorithms import RSAAlgorithm

import domain.auth.dependency as dep

_KID = "test-kid"
_CLIENT_ID = "client_test_123"
_ISSUER = f"https://api.workos.com/user_management/{_CLIENT_ID}"


def _make_key_and_jwk() -> tuple[rsa.RSAPrivateKey, dict]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = json.loads(RSAAlgorithm.to_jwk(key.public_key()))
    jwk["kid"] = _KID
    return key, jwk


def _mint(key: rsa.RSAPrivateKey, **claim_overrides) -> str:
    now = int(time.time())
    claims = {
        "sub": "user_01ABC",
        "sid": "session_01XYZ",
        "iss": _ISSUER,
        "org_id": "org_01ORG",
        "exp": now + 300,
        "iat": now,
    }
    claims.update(claim_overrides)
    # Drop any claims with None value
    claims = {k: v for k, v in claims.items() if v is not None}
    return jwt.encode(claims, key, algorithm="RS256", headers={"kid": _KID})


def _patch(monkeypatch, jwk: dict) -> None:
    monkeypatch.setattr(dep, "_WORKOS_CLIENT_ID", _CLIENT_ID)
    monkeypatch.setattr(dep, "_WORKOS_ISSUER", _ISSUER)

    async def fake_fetch() -> list[dict]:
        return [jwk]

    monkeypatch.setattr(dep, "_fetch_jwks", fake_fetch)


def test_valid_token_is_accepted(monkeypatch) -> None:
    key, jwk = _make_key_and_jwk()
    _patch(monkeypatch, jwk)

    user = anyio.run(dep.validate_token, _mint(key))

    assert user.id == "user_01ABC"
    assert user.session_id == "session_01XYZ"
    assert user.org_id == "org_01ORG"


def test_expired_token_is_rejected(monkeypatch) -> None:
    key, jwk = _make_key_and_jwk()
    _patch(monkeypatch, jwk)
    now = int(time.time())

    with pytest.raises(ValueError, match="expired"):
        anyio.run(dep.validate_token, _mint(key, exp=now - 10, iat=now - 320))


def test_wrong_issuer_is_rejected(monkeypatch) -> None:
    key, jwk = _make_key_and_jwk()
    _patch(monkeypatch, jwk)

    with pytest.raises(ValueError):
        anyio.run(dep.validate_token, _mint(key, iss="https://evil.example.com/"))


def test_unknown_signing_key_is_rejected(monkeypatch) -> None:
    _key, jwk = _make_key_and_jwk()
    _patch(monkeypatch, jwk)
    # Sign with a different key than the one published in the JWKS.
    other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    with pytest.raises(ValueError):
        anyio.run(dep.validate_token, _mint(other_key))


def test_unconfigured_client_raises(monkeypatch) -> None:
    monkeypatch.setattr(dep, "_WORKOS_CLIENT_ID", "")

    with pytest.raises(ValueError, match="not configured"):
        anyio.run(dep.validate_token, "any.token.here")


def test_token_requires_subject(monkeypatch) -> None:
    key, jwk = _make_key_and_jwk()
    _patch(monkeypatch, jwk)

    with pytest.raises(ValueError, match="Token validation failed"):
        anyio.run(dep.validate_token, _mint(key, sub=None))


def test_beta_access_allows_matching_org(monkeypatch) -> None:
    monkeypatch.setenv("BETA_ALLOWED_ORG_IDS", "org_allowed,org_other")
    monkeypatch.delenv("BETA_ALLOWED_USER_IDS", raising=False)
    user = dep.AuthenticatedUser(
        id="user_1", email="user@example.test", session_id="sess", org_id="org_allowed"
    )

    assert dep.authorize_beta_access(user) is user


def test_production_starts_without_a_beta_allowlist(monkeypatch) -> None:
    """The waitlist, not an allowlist, is how the alpha admits people.

    Requiring an allowlist to boot made no sense for self-serve signup, and the
    old fail-closed pairing was worse than it looked: `authorize_beta_access`
    runs inside `get_current_user`, so an unconfigured allowlist in production
    would have 403'd every authenticated request rather than just the gated
    ones. Product access is gated by `approved` via `get_approved_user`.
    """
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setattr(dep, "_WORKOS_CLIENT_ID", "client_test")
    monkeypatch.delenv("BETA_ALLOWED_ORG_IDS", raising=False)
    monkeypatch.delenv("BETA_ALLOWED_USER_IDS", raising=False)

    dep.validate_production_auth_configuration()


def test_production_still_requires_a_workos_client(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setattr(dep, "_WORKOS_CLIENT_ID", "")

    with pytest.raises(RuntimeError, match="WORKOS_CLIENT_ID"):
        dep.validate_production_auth_configuration()


def test_beta_access_passes_through_when_no_allowlist_in_production(monkeypatch) -> None:
    """An absent allowlist is not a closed door; the waitlist gate decides."""
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.delenv("BETA_ALLOWED_ORG_IDS", raising=False)
    monkeypatch.delenv("BETA_ALLOWED_USER_IDS", raising=False)
    user = dep.AuthenticatedUser(
        id="user_1", email="user@example.test", session_id="sess", org_id=None
    )

    assert dep.authorize_beta_access(user) is user


def test_beta_access_still_enforces_a_configured_allowlist(monkeypatch) -> None:
    """Setting an allowlist keeps it a hard gate — the opt-in behaviour is intact."""
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("BETA_ALLOWED_USER_IDS", "user_allowed")
    monkeypatch.delenv("BETA_ALLOWED_ORG_IDS", raising=False)
    denied = dep.AuthenticatedUser(
        id="user_denied", email="user@example.test", session_id="sess", org_id=None
    )

    with pytest.raises(dep.HTTPException) as exc_info:
        dep.authorize_beta_access(denied)
    assert exc_info.value.status_code == 403

    allowed = dep.AuthenticatedUser(
        id="user_allowed", email="user@example.test", session_id="sess", org_id=None
    )
    assert dep.authorize_beta_access(allowed) is allowed


def test_token_extracts_role_and_permissions(monkeypatch) -> None:
    key, jwk = _make_key_and_jwk()
    _patch(monkeypatch, jwk)
    token = _mint(key, role="beta_admin", permissions=["usage:unlimited"])

    user = anyio.run(dep.validate_token, token)

    assert user.role == "beta_admin"
    assert user.permissions == ("usage:unlimited",)


def test_token_without_org_claims_yields_empty_permissions(monkeypatch) -> None:
    key, jwk = _make_key_and_jwk()
    _patch(monkeypatch, jwk)

    user = anyio.run(dep.validate_token, _mint(key))

    assert user.role is None
    assert user.permissions == ()
