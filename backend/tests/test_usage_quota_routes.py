from __future__ import annotations

import anyio
import pytest
from fastapi import HTTPException

from domain.auth.dependency import AuthenticatedUser
from domain.usage.router import read_usage
from services import usage_quota as uq


def _user(*permissions: str) -> AuthenticatedUser:
    return AuthenticatedUser(
        id="user_1",
        email="user@example.test",
        session_id="sess",
        org_id=None,
        permissions=permissions,
    )


@pytest.fixture(autouse=True)
def _isolated_store(tmp_path, monkeypatch):
    monkeypatch.setattr(uq, "get_usage_store", lambda: uq.LocalUsageQuotaStore(root=tmp_path))
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("USAGE_QUOTA_DOCUMENTS_LIMIT", "1")
    monkeypatch.setenv("USAGE_QUOTA_HEARING_LIMIT", "1")


def test_document_quota_blocks_the_second_analysis_in_production(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    anyio.run(uq.enforce_usage_quota, _user(), "documents")

    with pytest.raises(HTTPException) as exc_info:
        anyio.run(uq.enforce_usage_quota, _user(), "documents")

    assert exc_info.value.status_code == 429


def test_document_quota_never_blocks_an_exempt_user() -> None:
    for _ in range(5):
        anyio.run(uq.enforce_usage_quota, _user("usage:unlimited"), "documents")


def test_hearing_quota_allows_then_blocks() -> None:
    assert anyio.run(uq.check_usage_quota, _user(), "hearing") is True
    assert anyio.run(uq.check_usage_quota, _user(), "hearing") is False


def test_usage_endpoint_reports_counts_and_limits() -> None:
    anyio.run(uq.enforce_usage_quota, _user(), "documents")

    response = read_usage(user=_user())

    assert response.unlimited is False
    assert response.window == uq.current_window_key()
    documents = next(c for c in response.counters if c.action == "documents")
    assert documents.used == 1
    assert documents.limit == 1


def test_usage_endpoint_reports_unlimited_without_counters() -> None:
    response = read_usage(user=_user("usage:unlimited"))

    assert response.unlimited is True
    assert response.counters == []


def test_development_bypasses_usage_quota_and_reports_unlimited(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "development")

    for _ in range(5):
        anyio.run(uq.enforce_usage_quota, _user(), "documents")

    response = read_usage(user=_user())
    assert response.unlimited is True
    assert response.counters == []
