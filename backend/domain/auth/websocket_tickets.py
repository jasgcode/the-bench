"""Short-lived, single-use authentication tickets for hearing WebSockets."""

from __future__ import annotations

import hashlib
import secrets
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass
from urllib.parse import parse_qs

from .dependency import AuthenticatedUser


@dataclass(frozen=True)
class _TicketGrant:
    user: AuthenticatedUser
    hearing_id: str
    expires_at: float


class WebSocketTicketStore:
    """Bounded process-local ticket exchange for the single-replica alpha."""

    def __init__(self, ttl_seconds: int = 30, max_tickets: int = 2048) -> None:
        self.ttl_seconds = ttl_seconds
        self.max_tickets = max_tickets
        self._tickets: OrderedDict[str, _TicketGrant] = OrderedDict()
        self._lock = threading.Lock()

    @property
    def size(self) -> int:
        with self._lock:
            return len(self._tickets)

    def issue(self, user: AuthenticatedUser, hearing_id: str) -> str:
        ticket = secrets.token_urlsafe(32)
        digest = _digest(ticket)
        now = time.monotonic()
        with self._lock:
            self._prune_expired(now)
            while len(self._tickets) >= self.max_tickets:
                self._tickets.popitem(last=False)
            self._tickets[digest] = _TicketGrant(
                user=user,
                hearing_id=hearing_id,
                expires_at=now + self.ttl_seconds,
            )
        return ticket

    def consume(self, ticket: str, hearing_id: str) -> AuthenticatedUser | None:
        if not ticket or len(ticket) > 200:
            return None
        now = time.monotonic()
        with self._lock:
            grant = self._tickets.pop(_digest(ticket), None)
            self._prune_expired(now)
        if grant is None or grant.expires_at < now or grant.hearing_id != hearing_id:
            return None
        return grant.user

    def _prune_expired(self, now: float) -> None:
        expired = [key for key, grant in self._tickets.items() if grant.expires_at < now]
        for key in expired:
            self._tickets.pop(key, None)


def _digest(ticket: str) -> str:
    return hashlib.sha256(ticket.encode("utf-8")).hexdigest()


websocket_ticket_store = WebSocketTicketStore()


class WebSocketQueryRedactionMiddleware:
    """Extract a WS ticket then erase the original query before server logging."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope.get("type") == "websocket":
            raw_query = scope.get("query_string", b"")
            values = parse_qs(raw_query.decode("ascii", errors="ignore"), keep_blank_values=True)
            ticket = (values.get("ticket") or [""])[0]
            state = scope.setdefault("state", {})
            state["ws_ticket"] = ticket
            scope["query_string"] = b""
        await self.app(scope, receive, send)
