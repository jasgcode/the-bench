from __future__ import annotations

from collections.abc import Generator
from datetime import UTC, datetime
from unittest.mock import patch

import anyio
import pytest
from azure.cosmos.exceptions import (
    CosmosHttpResponseError,
    CosmosResourceExistsError,
    CosmosResourceNotFoundError,
)
from fastapi import HTTPException

from domain.auth.dependency import AuthenticatedUser
from services import usage_quota as uq
from services.cloud_state import CosmosConfig


@pytest.fixture(autouse=True)
def _reset_store(monkeypatch) -> Generator[None]:
    """Reset the usage store before each test to avoid cross-test pollution."""
    monkeypatch.setenv("APP_ENV", "production")
    uq.reset_usage_store()
    yield
    uq.reset_usage_store()


def _user(*permissions: str) -> AuthenticatedUser:
    return AuthenticatedUser(
        id="user_1",
        email="user@example.test",
        session_id="sess",
        org_id=None,
        permissions=permissions,
    )


def test_exempt_only_with_the_unlimited_permission() -> None:
    assert uq.is_exempt(_user("usage:unlimited")) is True
    assert uq.is_exempt(_user("some:other")) is False
    assert uq.is_exempt(_user()) is False


def test_limit_reads_env_with_default(monkeypatch) -> None:
    monkeypatch.delenv("USAGE_QUOTA_HEARING_LIMIT", raising=False)
    assert uq.limit_for("hearing") == 40

    monkeypatch.setenv("USAGE_QUOTA_HEARING_LIMIT", "3")
    assert uq.limit_for("hearing") == 3


@pytest.mark.parametrize("raw", ["not-a-number", "0", "-5"])
def test_limit_falls_back_to_default_for_unusable_env(monkeypatch, raw: str) -> None:
    """A non-positive limit is not a way to disable the action; it reads as unset."""
    monkeypatch.setenv("USAGE_QUOTA_HEARING_LIMIT", raw)
    assert uq.limit_for("hearing") == 40


@pytest.mark.parametrize(("window", "key"), [(None, "2026-07"), ("day", "2026-07-25")])
def test_window_key(monkeypatch, window: str | None, key: str) -> None:
    if window is None:
        monkeypatch.delenv("USAGE_QUOTA_WINDOW", raising=False)
    else:
        monkeypatch.setenv("USAGE_QUOTA_WINDOW", window)
    assert uq.current_window_key(datetime(2026, 7, 25, 12, 0, tzinfo=UTC)) == key


def test_month_window_resets_at_next_month(monkeypatch) -> None:
    monkeypatch.setenv("USAGE_QUOTA_WINDOW", "month")
    now = datetime(2026, 12, 25, 12, 0, tzinfo=UTC)

    assert uq.window_resets_at(now) == datetime(2027, 1, 1, tzinfo=UTC)


def test_local_store_counts_until_the_limit(tmp_path) -> None:
    store = uq.LocalUsageQuotaStore(root=tmp_path)

    assert store.consume("user_1", "hearing", "2026-07", 2) is True
    assert store.consume("user_1", "hearing", "2026-07", 2) is True
    assert store.consume("user_1", "hearing", "2026-07", 2) is False


def test_local_store_isolates_users_actions_and_windows(tmp_path) -> None:
    store = uq.LocalUsageQuotaStore(root=tmp_path)

    assert store.consume("user_1", "hearing", "2026-07", 1) is True
    assert store.consume("user_2", "hearing", "2026-07", 1) is True
    assert store.consume("user_1", "documents", "2026-07", 1) is True
    assert store.consume("user_1", "hearing", "2026-08", 1) is True

    assert store.consume("user_1", "hearing", "2026-07", 1) is False


def test_local_store_rejects_a_zero_limit(tmp_path) -> None:
    store = uq.LocalUsageQuotaStore(root=tmp_path)

    assert store.consume("user_1", "hearing", "2026-07", 0) is False


def test_local_store_reads_current_counts(tmp_path) -> None:
    store = uq.LocalUsageQuotaStore(root=tmp_path)
    store.consume("user_1", "hearing", "2026-07", 5)
    store.consume("user_1", "hearing", "2026-07", 5)
    store.consume("user_1", "documents", "2026-07", 5)

    assert store.read("user_1", "2026-07") == {"hearing": 2, "documents": 1}


def test_local_store_read_is_empty_for_unknown_user(tmp_path) -> None:
    store = uq.LocalUsageQuotaStore(root=tmp_path)

    assert store.read("nobody", "2026-07") == {}


class _StubContainer:
    """Records calls and replays a scripted sequence of patch outcomes."""

    def __init__(self, patch_results: list, query_results: list | None = None) -> None:
        self.patch_results = patch_results
        self.patch_calls: list[dict] = []
        self.created: list[dict] = []
        self.create_error: Exception | None = None
        self.query_results = query_results if query_results is not None else []
        self.query_calls: list[dict] = []

    def query_items(self, *, query, parameters=None, partition_key=None):
        self.query_calls.append(
            {"query": query, "parameters": parameters, "partition_key": partition_key}
        )
        return list(self.query_results)

    def patch_item(self, *, item, partition_key, patch_operations, filter_predicate=None):
        self.patch_calls.append(
            {
                "item": item,
                "partition_key": partition_key,
                "patch_operations": patch_operations,
                "filter_predicate": filter_predicate,
            }
        )
        outcome = self.patch_results.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    def create_item(self, document):
        if self.create_error is not None:
            raise self.create_error
        self.created.append(document)
        return document


def _cosmos_store(container: _StubContainer) -> uq.CosmosUsageQuotaStore:
    config = CosmosConfig(
        endpoint="https://example.documents.azure.test",
        key="k",
        database="bench",
        container="user-state",
    )
    store = uq.CosmosUsageQuotaStore(config=config)
    store._container = container
    return store


def _http_error(status_code: int) -> CosmosHttpResponseError:
    error = CosmosHttpResponseError(message="stub")
    error.status_code = status_code
    return error


def test_cosmos_consume_issues_a_guarded_atomic_increment() -> None:
    container = _StubContainer(patch_results=[{"count": 1}])
    store = _cosmos_store(container)

    assert store.consume("user_1", "hearing", "2026-07", 20) is True

    call = container.patch_calls[0]
    assert call["item"] == "usage:hearing:2026-07"
    assert call["partition_key"] == "user_1"
    assert call["patch_operations"] == [{"op": "incr", "path": "/count", "value": 1}]
    assert call["filter_predicate"] == "FROM c WHERE c.count < 20"


def test_cosmos_consume_returns_false_when_the_predicate_fails() -> None:
    container = _StubContainer(patch_results=[_http_error(412)])
    store = _cosmos_store(container)

    assert store.consume("user_1", "hearing", "2026-07", 20) is False
    assert container.created == []


def test_cosmos_consume_creates_the_document_on_first_use() -> None:
    container = _StubContainer(patch_results=[CosmosResourceNotFoundError(message="stub")])
    store = _cosmos_store(container)

    assert store.consume("user_1", "hearing", "2026-07", 20) is True

    document = container.created[0]
    assert document["id"] == "usage:hearing:2026-07"
    assert document["userId"] == "user_1"
    assert document["kind"] == "usage-quota"
    assert document["action"] == "hearing"
    assert document["window"] == "2026-07"
    assert document["count"] == 1
    assert document["ttl"] == uq.window_ttl_seconds()


def test_cosmos_consume_retries_the_patch_when_a_concurrent_creator_wins() -> None:
    container = _StubContainer(
        patch_results=[CosmosResourceNotFoundError(message="stub"), {"count": 2}]
    )
    container.create_error = CosmosResourceExistsError(message="stub")
    store = _cosmos_store(container)

    assert store.consume("user_1", "hearing", "2026-07", 20) is True
    assert len(container.patch_calls) == 2


def test_cosmos_consume_returns_false_when_the_retry_hits_the_limit() -> None:
    container = _StubContainer(
        patch_results=[CosmosResourceNotFoundError(message="stub"), _http_error(412)]
    )
    container.create_error = CosmosResourceExistsError(message="stub")
    store = _cosmos_store(container)

    assert store.consume("user_1", "hearing", "2026-07", 20) is False


def test_cosmos_consume_rejects_a_zero_limit_without_touching_cosmos() -> None:
    container = _StubContainer(patch_results=[])
    store = _cosmos_store(container)

    assert store.consume("user_1", "hearing", "2026-07", 0) is False
    assert container.patch_calls == []
    assert container.created == []


def test_cosmos_read_returns_counts_and_quotes_the_reserved_count_word() -> None:
    """`COUNT` is a reserved word in Cosmos SQL; a bare `c.count` projection is
    a parse error, so the query must project it as `c["count"]`."""
    container = _StubContainer(
        patch_results=[],
        query_results=[{"action": "hearing", "used": 2}, {"action": "documents", "used": 7}],
    )
    store = _cosmos_store(container)

    assert store.read("user_1", "2026-07") == {"hearing": 2, "documents": 7}

    call = container.query_calls[0]
    assert 'c["count"] AS used' in call["query"]
    assert call["partition_key"] == "user_1"
    assert call["parameters"] == [{"name": "@window", "value": "2026-07"}]


def test_cosmos_consume_propagates_unexpected_errors() -> None:
    container = _StubContainer(patch_results=[_http_error(503)])
    store = _cosmos_store(container)

    with pytest.raises(CosmosHttpResponseError):
        store.consume("user_1", "hearing", "2026-07", 20)


class _FakeStore:
    def __init__(self, allow: bool = True, error: Exception | None = None) -> None:
        self.allow = allow
        self.error = error
        self.calls: list[tuple[str, str, str, int]] = []

    def consume(self, user_id: str, action: str, window: str, limit: int) -> bool:
        if self.error is not None:
            raise self.error
        self.calls.append((user_id, action, window, limit))
        return self.allow

    def read(self, user_id: str, window: str) -> dict[str, int]:
        if self.error is not None:
            raise self.error
        return {"hearing": 3}


def test_exempt_user_never_touches_the_store(monkeypatch) -> None:
    store = _FakeStore(allow=False)
    monkeypatch.setattr(uq, "get_usage_store", lambda: store)

    assert anyio.run(uq.check_usage_quota, _user("usage:unlimited"), "hearing") is True
    assert store.calls == []


def test_check_returns_false_when_the_store_denies(monkeypatch) -> None:
    monkeypatch.setattr(uq, "get_usage_store", lambda: _FakeStore(allow=False))

    assert anyio.run(uq.check_usage_quota, _user(), "hearing") is False


def test_store_failure_fails_open_and_warns(monkeypatch) -> None:
    monkeypatch.setattr(uq, "get_usage_store", lambda: _FakeStore(error=RuntimeError("down")))

    with patch.object(uq.logger, "warning") as mock_warning:
        allowed = anyio.run(uq.check_usage_quota, _user(), "hearing")

    assert allowed is True
    assert mock_warning.called
    assert "quota store unavailable" in str(mock_warning.call_args)


def test_enforce_raises_429_with_retry_after(monkeypatch) -> None:
    monkeypatch.setattr(uq, "get_usage_store", lambda: _FakeStore(allow=False))

    with pytest.raises(HTTPException) as exc_info:
        anyio.run(uq.enforce_usage_quota, _user(), "hearing")

    assert exc_info.value.status_code == 429
    assert exc_info.value.headers is not None
    assert "Retry-After" in exc_info.value.headers


def test_snapshot_reports_unlimited_for_exempt_users(monkeypatch) -> None:
    monkeypatch.setattr(uq, "get_usage_store", lambda: _FakeStore())

    unlimited, counts = uq.usage_snapshot(_user("usage:unlimited"))

    assert unlimited is True
    assert counts == {}


def test_snapshot_returns_counts_for_limited_users(monkeypatch) -> None:
    monkeypatch.setattr(uq, "get_usage_store", lambda: _FakeStore())

    unlimited, counts = uq.usage_snapshot(_user())

    assert unlimited is False
    assert counts == {"hearing": 3}


def test_snapshot_fails_open_to_empty_counts(monkeypatch) -> None:
    monkeypatch.setattr(uq, "get_usage_store", lambda: _FakeStore(error=RuntimeError("down")))

    unlimited, counts = uq.usage_snapshot(_user())

    assert unlimited is False
    assert counts == {}
