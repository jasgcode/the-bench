"""Waitlist authorization tests."""

from __future__ import annotations

import time
from types import SimpleNamespace

import anyio
import pytest
from fastapi import HTTPException

import domain.auth.dependency as dep


def _user(user_id: str = "user_1") -> dep.AuthenticatedUser:
    return dep.AuthenticatedUser(
        id=user_id,
        email=f"{user_id}@example.test",
        session_id="sess",
        org_id=None,
    )


def test_authenticated_users_are_admitted(monkeypatch) -> None:
    """WorkOS gates signup, so a valid session is already an admitted account.

    An unapproved AuthKit waitlist entry is not a WorkOS user and never receives
    a session, so it cannot reach this code. There is nothing left for the app to
    approve, in production or anywhere else.
    """
    monkeypatch.setenv("APP_ENV", "production")
    user = _user()

    assert dep.authorize_waitlist_access(user, approved=True) is user


def test_new_profiles_default_to_approved() -> None:
    """The stored default has to agree with the gate, or every new user is locked out."""
    from services.cloud_state import CurrentUser

    profile = CurrentUser(
        id="user_1",
        email="user_1@example.test",
        displayName="User One",
        initials="UO",
        plan="free",
        planLabel="Free",
        joinedAt="2026-08-30",
    )

    assert profile.approved is True


def test_explicit_revocation_still_blocks(monkeypatch) -> None:
    """The flag survives as a suspension switch, usable without touching WorkOS."""
    monkeypatch.setenv("APP_ENV", "production")

    with pytest.raises(HTTPException, match="suspended"):
        dep.authorize_waitlist_access(_user("user_banned"), approved=False)


def test_revocation_applies_outside_production_too(monkeypatch) -> None:
    """Development no longer auto-approves: the gate means the same thing everywhere."""
    monkeypatch.setenv("APP_ENV", "development")

    with pytest.raises(HTTPException, match="suspended"):
        dep.authorize_waitlist_access(_user("user_banned"), approved=False)


@pytest.mark.anyio
async def test_approved_user_state_lookup_does_not_block_event_loop(monkeypatch) -> None:
    from services import cloud_state

    user = dep.AuthenticatedUser(
        id="user-approved",
        email="approved@example.test",
        session_id="sess",
        org_id=None,
    )

    def slow_user_state(*_args, **_kwargs):
        time.sleep(0.1)
        return SimpleNamespace(user=SimpleNamespace(approved=True))

    monkeypatch.setattr(cloud_state, "get_user_state", slow_user_state)
    started = anyio.current_time()
    ticked_at = None

    async def approve() -> None:
        await dep.get_approved_user(user)

    async def tick() -> None:
        nonlocal ticked_at
        await anyio.sleep(0.01)
        ticked_at = anyio.current_time()

    async with anyio.create_task_group() as task_group:
        task_group.start_soon(approve)
        task_group.start_soon(tick)

    assert ticked_at is not None
    assert ticked_at - started < 0.05
