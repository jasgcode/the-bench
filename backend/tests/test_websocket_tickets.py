from concurrent.futures import ThreadPoolExecutor

import pytest

from domain.auth.dependency import AuthenticatedUser
from domain.auth.websocket_tickets import (
    WebSocketQueryRedactionMiddleware,
    WebSocketTicketStore,
)


def user() -> AuthenticatedUser:
    return AuthenticatedUser(
        id="user_1",
        email="u@example.test",
        session_id="auth_1",
        org_id=None,
    )


def test_ticket_is_single_use_and_bound_to_hearing() -> None:
    store = WebSocketTicketStore(ttl_seconds=30, max_tickets=10)
    ticket = store.issue(user(), "hearing-1")

    assert store.consume(ticket, "hearing-1") == user()
    assert store.consume(ticket, "hearing-1") is None

    wrong_hearing_ticket = store.issue(user(), "hearing-1")
    assert store.consume(wrong_hearing_ticket, "hearing-2") is None


def test_concurrent_ticket_consume_has_one_winner() -> None:
    store = WebSocketTicketStore(ttl_seconds=30, max_tickets=10)
    ticket = store.issue(user(), "hearing-1")

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda _index: store.consume(ticket, "hearing-1"), range(8)))

    assert sum(result is not None for result in results) == 1


def test_ticket_store_is_bounded_and_expires(monkeypatch) -> None:
    now = 100.0
    monkeypatch.setattr("domain.auth.websocket_tickets.time.monotonic", lambda: now)
    store = WebSocketTicketStore(ttl_seconds=1, max_tickets=2)
    first = store.issue(user(), "h1")
    store.issue(user(), "h2")
    store.issue(user(), "h3")

    assert store.size == 2
    assert store.consume(first, "h1") is None
    now = 102.0
    expired = store.issue(user(), "h4")
    now = 104.0
    assert store.consume(expired, "h4") is None


@pytest.mark.anyio
async def test_websocket_middleware_removes_query_before_application_sees_scope() -> None:
    seen_scope: dict = {}

    async def inner(scope, receive, send) -> None:
        seen_scope.update(scope)

    middleware = WebSocketQueryRedactionMiddleware(inner)
    scope = {
        "type": "websocket",
        "query_string": b"ticket=secret-ticket&ignored=value",
        "state": {},
    }

    async def unused() -> dict:
        return {}

    await middleware(scope, unused, unused)

    assert seen_scope["query_string"] == b""
    assert seen_scope["state"]["ws_ticket"] == "secret-ticket"
