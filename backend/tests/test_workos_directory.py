"""Tests for the WorkOS user directory and seeded user-state provisioning."""

from __future__ import annotations

from types import SimpleNamespace

import httpx
import pytest

import services.workos_directory as wd
from services.cloud_state import DEFAULT_USER, LocalCosmosUserStateStore
from services.workos_directory import (
    LocalWorkOSUserDirectory,
    WorkOSConfig,
    WorkOSDirectoryUnavailableError,
    WorkOSUserDirectory,
    _profile_from_workos,
    validate_production_workos_directory_configuration,
)


def test_profile_mapping_from_workos_payload() -> None:
    user = _profile_from_workos(
        {
            "email": "ada@example.com",
            "first_name": "Ada",
            "last_name": "Lovelace",
            "created_at": "2021-01-02T00:00:00Z",
        },
        "user_01ADA",
    )

    assert user.id == "user_01ADA"
    assert user.email == "ada@example.com"
    assert user.display_name == "Ada Lovelace"
    assert user.initials == "AL"
    assert user.joined_at == "2021-01-02T00:00:00Z"


def test_real_directory_fetches_and_maps(monkeypatch) -> None:
    def fake_get(url, headers, timeout):
        assert url.endswith("/user_management/users/user_01ADA")
        assert headers["Authorization"] == "Bearer sk_test_x"
        return SimpleNamespace(
            raise_for_status=lambda: None,
            json=lambda: {"email": "ada@example.com", "first_name": "Ada", "last_name": "Lovelace"},
        )

    monkeypatch.setattr(httpx, "get", fake_get)
    directory = WorkOSUserDirectory(WorkOSConfig(api_key="sk_test_x"))

    user = directory.get_profile("user_01ADA")

    assert user.email == "ada@example.com"
    assert user.display_name == "Ada Lovelace"


def test_real_directory_degrades_to_default_on_error(monkeypatch) -> None:
    def boom(*_args, **_kwargs):
        raise httpx.ConnectError("network down")

    monkeypatch.setattr(httpx, "get", boom)
    directory = WorkOSUserDirectory(WorkOSConfig(api_key="sk_test_x"))

    user = directory.get_profile("user_01ZZZ")

    assert user.id == "user_01ZZZ"
    assert user.email == DEFAULT_USER.email  # placeholder fallback, no raise


def test_local_directory_is_deterministic_and_non_placeholder() -> None:
    user = LocalWorkOSUserDirectory().get_profile("user_01ABC")

    assert user.id == "user_01ABC"
    assert user.email == "user_01ABC@local.test"
    assert user.email != DEFAULT_USER.email


def test_provisioning_seeds_authoritative_profile(tmp_path) -> None:
    store = LocalCosmosUserStateStore(tmp_path)
    directory = LocalWorkOSUserDirectory()

    # First touch provisions from the seed factory (not the placeholder default).
    provisioned = store.get_user("user_01ABC", seed_factory=directory.get_profile)
    reloaded = LocalCosmosUserStateStore(tmp_path).get_user("user_01ABC")

    assert provisioned.email == "user_01ABC@local.test"
    assert reloaded.email == "user_01ABC@local.test"


def test_directory_selection_prefers_local_when_unconfigured(monkeypatch) -> None:
    monkeypatch.delenv("WORKOS_API_KEY", raising=False)
    monkeypatch.delenv("WORKOS_DIRECTORY_BACKEND", raising=False)
    assert wd._use_real_workos() is False


def test_production_requires_real_configured_directory(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("WORKOS_DIRECTORY_BACKEND", "local")
    monkeypatch.delenv("WORKOS_API_KEY", raising=False)

    with pytest.raises(RuntimeError, match="WorkOS directory"):
        validate_production_workos_directory_configuration()


def test_production_profile_failure_does_not_degrade_to_placeholder(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")

    def boom(*_args, **_kwargs):
        raise httpx.ConnectError("network down")

    monkeypatch.setattr(httpx, "get", boom)
    directory = WorkOSUserDirectory(WorkOSConfig(api_key="sk_test_x"))

    with pytest.raises(WorkOSDirectoryUnavailableError):
        directory.get_profile("user_01ZZZ")


def test_first_profile_update_uses_authoritative_seed_and_writes_nothing_on_failure(
    tmp_path,
) -> None:
    from services.cloud_state import UserStateUpdate

    store = LocalCosmosUserStateStore(tmp_path)

    def unavailable(_user_id: str):
        raise WorkOSDirectoryUnavailableError("unavailable")

    with pytest.raises(WorkOSDirectoryUnavailableError):
        store.apply_update(
            "user_01NEW",
            UserStateUpdate(displayName="New name"),
            seed_factory=unavailable,
        )

    assert list(tmp_path.rglob("*.json")) == []
