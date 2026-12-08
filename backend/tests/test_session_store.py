"""Tests for per-user session persistence (sidebar history backing)."""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from azure.core import MatchConditions
from azure.core.exceptions import ResourceModifiedError

from services.session_store import (
    CosmosSessionStore,
    LocalCosmosSessionStore,
    SessionConflictError,
    SessionCosmosConfig,
    SessionCreate,
    SessionRecord,
    SessionUpdate,
)

_SAMPLE_CONTENT = {
    "transcript": [{"speaker": "counsel", "text": "May it please the court."}],
    "scores": [{"label": "persuasiveness", "value": 0.82}],
    "agenda": [{"id": "a1", "title": "Standing"}],
}


def _create(mode="hearing", title="Untitled hearing", sid="s1", query=None) -> SessionCreate:
    return SessionCreate(id=sid, mode=mode, title=title, query=query)


def test_list_is_per_user_isolated(tmp_path) -> None:
    store = LocalCosmosSessionStore(tmp_path)
    store.create_session("user_A", _create(sid="a1"))
    store.create_session("user_B", _create(sid="b1"))

    assert {s.id for s in store.list_sessions("user_A")} == {"a1"}
    assert {s.id for s in store.list_sessions("user_B")} == {"b1"}


def test_update_applies_patch_and_persists(tmp_path) -> None:
    store = LocalCosmosSessionStore(tmp_path)
    store.create_session("user_A", _create(sid="s1", title="Untitled"))

    updated = store.update_session(
        "user_A", "s1", SessionUpdate(title="Smith v. Aurora", started=True, pinned=True)
    )

    assert updated.title == "Smith v. Aurora"
    assert updated.started is True
    assert updated.pinned is True
    # Reload from a fresh store instance to prove it persisted.
    reloaded = LocalCosmosSessionStore(tmp_path).list_sessions("user_A")[0]
    assert reloaded.title == "Smith v. Aurora"
    assert reloaded.pinned is True


def test_partial_update_leaves_other_fields(tmp_path) -> None:
    store = LocalCosmosSessionStore(tmp_path)
    store.create_session("user_A", _create(sid="s1", title="Keep me"))

    store.update_session("user_A", "s1", SessionUpdate(pinned=True))

    record = store.list_sessions("user_A")[0]
    assert record.title == "Keep me"  # untouched
    assert record.pinned is True


def test_list_newest_first(tmp_path) -> None:
    store = LocalCosmosSessionStore(tmp_path)
    # created_at is wall-clock ISO; create with a tiny gap to guarantee ordering.
    import time

    store.create_session("user_A", _create(sid="old"))
    time.sleep(0.01)
    store.create_session("user_A", _create(sid="new"))

    ids = [s.id for s in store.list_sessions("user_A")]
    assert ids[0] == "new"


def test_content_round_trips_through_update_and_get(tmp_path) -> None:
    store = LocalCosmosSessionStore(tmp_path)
    store.create_session("user_A", _create(sid="s1"))

    store.update_session("user_A", "s1", SessionUpdate(content=_SAMPLE_CONTENT, started=True))

    # Reload from a fresh store instance to prove content persisted.
    fetched = LocalCosmosSessionStore(tmp_path).get_session("user_A", "s1")
    assert fetched.content == _SAMPLE_CONTENT
    assert fetched.started is True


def test_list_omits_content_but_get_includes_it(tmp_path, monkeypatch) -> None:
    from fastapi.testclient import TestClient

    import services.session_store as session_store_module
    from domain.auth.dependency import get_current_user
    from main import app

    monkeypatch.setattr(session_store_module, "session_store", LocalCosmosSessionStore(tmp_path))
    app.dependency_overrides[get_current_user] = lambda: _auth_user("user_A")
    try:
        client = TestClient(app)
        client.post("/api/sessions", json={"id": "s1", "mode": "hearing", "title": "Draft"})
        client.patch("/api/sessions/s1", json={"content": _SAMPLE_CONTENT})

        # The list view stays lightweight — no content payload per row.
        listed = client.get("/api/sessions")
        assert listed.status_code == 200
        assert listed.json()[0]["content"] is None

        # The single-session view carries the full content for restore-on-reopen.
        detail = client.get("/api/sessions/s1")
        assert detail.status_code == 200
        assert detail.json()["content"] == _SAMPLE_CONTENT

        assert client.get("/api/sessions/missing").status_code == 404
    finally:
        app.dependency_overrides.clear()


def _auth_user(user_id: str):
    from domain.auth.dependency import AuthenticatedUser

    return AuthenticatedUser(
        id=user_id, email=f"{user_id}@example.test", session_id="sess", org_id=None
    )


def test_sessions_routes_are_scoped_to_authenticated_user(tmp_path, monkeypatch) -> None:
    from fastapi.testclient import TestClient

    import services.session_store as session_store_module
    from domain.auth.dependency import get_current_user
    from main import app

    monkeypatch.setattr(session_store_module, "session_store", LocalCosmosSessionStore(tmp_path))
    app.dependency_overrides[get_current_user] = lambda: _auth_user("user_A")
    try:
        client = TestClient(app)
        created = client.post(
            "/api/sessions",
            json={"id": "s1", "mode": "hearing", "title": "First hearing"},
        )
        assert created.status_code == 200
        assert created.json()["id"] == "s1"

        other_store = session_store_module.session_store
        other_store.create_session("user_B", _create(sid="b1", title="Other user"))

        listed = client.get("/api/sessions")
        assert listed.status_code == 200
        assert [item["id"] for item in listed.json()] == ["s1"]
    finally:
        app.dependency_overrides.clear()


def test_sessions_routes_patch_and_delete(tmp_path, monkeypatch) -> None:
    from fastapi.testclient import TestClient

    import services.session_store as session_store_module
    from domain.auth.dependency import get_current_user
    from main import app

    monkeypatch.setattr(session_store_module, "session_store", LocalCosmosSessionStore(tmp_path))
    app.dependency_overrides[get_current_user] = lambda: _auth_user("user_A")
    try:
        client = TestClient(app)
        client.post("/api/sessions", json={"id": "s1", "mode": "hearing", "title": "Draft"})

        patched = client.patch("/api/sessions/s1", json={"title": "Final", "pinned": True})
        assert patched.status_code == 200
        assert patched.json()["title"] == "Final"
        assert patched.json()["pinned"] is True

        deleted = client.delete("/api/sessions/s1")
        assert deleted.status_code == 204
        assert client.get("/api/sessions").json() == []
    finally:
        app.dependency_overrides.clear()


def test_duplicate_session_create_returns_conflict_and_preserves_content(
    tmp_path, monkeypatch
) -> None:
    from fastapi.testclient import TestClient

    import services.session_store as session_store_module
    from domain.auth.dependency import get_current_user
    from main import app

    monkeypatch.setattr(session_store_module, "session_store", LocalCosmosSessionStore(tmp_path))
    app.dependency_overrides[get_current_user] = lambda: _auth_user("user_A")
    try:
        client = TestClient(app)
        client.post("/api/sessions", json={"id": "s1", "mode": "hearing", "title": "Saved"})
        client.patch("/api/sessions/s1", json={"started": True, "content": _SAMPLE_CONTENT})

        duplicate = client.post(
            "/api/sessions",
            json={"id": "s1", "mode": "hearing", "title": "Blank draft"},
        )

        assert duplicate.status_code == 409
        saved = client.get("/api/sessions/s1").json()
        assert saved["title"] == "Saved"
        assert saved["started"] is True
        assert saved["content"] == _SAMPLE_CONTENT
    finally:
        app.dependency_overrides.clear()


def test_sessions_routes_return_404_for_missing_session(tmp_path, monkeypatch) -> None:
    from fastapi.testclient import TestClient

    import services.session_store as session_store_module
    from domain.auth.dependency import get_current_user
    from main import app

    monkeypatch.setattr(session_store_module, "session_store", LocalCosmosSessionStore(tmp_path))
    app.dependency_overrides[get_current_user] = lambda: _auth_user("user_A")
    try:
        client = TestClient(app)

        assert client.patch("/api/sessions/missing", json={"title": "Nope"}).status_code == 404
        assert client.delete("/api/sessions/missing").status_code == 404
    finally:
        app.dependency_overrides.clear()


def test_session_create_rejects_unknown_mode() -> None:
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        SessionCreate(id="s1", mode="unknown", title="Bad mode")
    assert SessionCreate(id="s1", mode="socratic", title="Socratic").mode == "socratic"


def test_session_create_rejects_unsafe_identifier() -> None:
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        SessionCreate(id="../../other-user", mode="hearing", title="Bad id")


def test_session_update_rejects_oversized_content() -> None:
    from pydantic import ValidationError

    with pytest.raises(ValidationError, match="1 MiB"):
        SessionUpdate(content={"transcript": "x" * (1024 * 1024)})


def test_session_update_rejects_excessively_nested_content() -> None:
    from pydantic import ValidationError

    content: dict = {}
    cursor = content
    for _ in range(25):
        child: dict = {}
        cursor["child"] = child
        cursor = child

    with pytest.raises(ValidationError, match="nesting"):
        SessionUpdate(content=content)


def test_concurrent_updates_preserve_all_patches(tmp_path) -> None:
    # Regression: update_session used to be an unlocked read-modify-write, so
    # two threads could each read the same record and the second write reverted
    # the first writer's patch (demonstrated losing a `pinned` patch).
    store = LocalCosmosSessionStore(tmp_path)

    for attempt in range(10):
        session_id = f"s{attempt}"
        store.create_session("user_A", _create(sid=session_id, title="Start"))
        barrier = threading.Barrier(2)

        def patch_title(barrier: threading.Barrier = barrier, sid: str = session_id) -> None:
            barrier.wait()
            store.update_session("user_A", sid, SessionUpdate(title="Titled"))

        def patch_pin(barrier: threading.Barrier = barrier, sid: str = session_id) -> None:
            barrier.wait()
            store.update_session("user_A", sid, SessionUpdate(pinned=True))

        with ThreadPoolExecutor(max_workers=2) as pool:
            title_future = pool.submit(patch_title)
            pin_future = pool.submit(patch_pin)
            title_future.result()
            pin_future.result()

        final = store.get_session("user_A", session_id)
        assert final.title == "Titled", f"attempt {attempt}: title patch lost"
        assert final.pinned is True, f"attempt {attempt}: pinned patch lost"


class _FakeCosmosContainer:
    """Enough of a Cosmos container to drive the ETag retry loop."""

    def __init__(self, fail_times: int = 0) -> None:
        self.etag = "etag-1"
        self.fail_times = fail_times
        self.upsert_calls: list[dict] = []

    def read_item(self, item: str, partition_key: str) -> dict:
        record = SessionRecord(
            id=item,
            mode="hearing",
            title="Start",
            createdAt="2026-08-29T00:00:00+00:00",
            pinned=False,
        )
        return {
            "_etag": self.etag,
            "session": record.model_dump(mode="json", by_alias=True),
        }

    def upsert_item(self, envelope: dict, **kwargs) -> dict:
        self.upsert_calls.append(kwargs)
        if self.fail_times > 0:
            self.fail_times -= 1
            raise ResourceModifiedError("etag mismatch")
        return envelope


def _cosmos_store_with(container: _FakeCosmosContainer) -> CosmosSessionStore:
    config = SessionCosmosConfig(
        endpoint="https://example.test", key="key", database="bench", container="sessions"
    )
    store = CosmosSessionStore(config)
    store._container = container
    return store


def test_cosmos_update_is_etag_guarded_and_retries_on_conflict() -> None:
    container = _FakeCosmosContainer(fail_times=1)
    store = _cosmos_store_with(container)

    updated = store.update_session("user_A", "s1", SessionUpdate(title="Titled"))

    assert updated.title == "Titled"
    # Every write carried the ETag precondition...
    assert container.upsert_calls[0] == {
        "etag": "etag-1",
        "match_condition": MatchConditions.IfNotModified,
    }
    # ...and the conflict re-read the record and wrote again.
    assert container.upsert_calls[1] == {
        "etag": "etag-1",
        "match_condition": MatchConditions.IfNotModified,
    }


def test_cosmos_update_raises_conflict_after_retry_budget() -> None:
    store = _cosmos_store_with(_FakeCosmosContainer(fail_times=99))

    with pytest.raises(SessionConflictError):
        store.update_session("user_A", "s1", SessionUpdate(title="Titled"))


def test_patch_route_maps_concurrent_conflict_to_409(tmp_path, monkeypatch) -> None:
    from fastapi.testclient import TestClient

    import services.session_store as session_store_module
    from domain.auth.dependency import get_current_user
    from main import app

    class _ConflictingStore:
        def update_session(
            self, user_id: str, session_id: str, patch: SessionUpdate
        ) -> SessionRecord:
            raise SessionConflictError(session_id)

    monkeypatch.setattr(session_store_module, "session_store", _ConflictingStore())
    app.dependency_overrides[get_current_user] = lambda: _auth_user("user_A")
    try:
        client = TestClient(app)
        response = client.patch("/api/sessions/s1", json={"title": "Racing"})
        assert response.status_code == 409
        assert response.json()["detail"] == "Session was modified concurrently, retry"
    finally:
        app.dependency_overrides.clear()
