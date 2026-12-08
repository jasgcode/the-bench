import pytest
from fastapi import HTTPException

from services.rate_limits import InMemoryRateLimiter, enforce_rate_limit


def test_rate_limiter_rejects_after_limit() -> None:
    limiter = InMemoryRateLimiter(clock=lambda: 100.0)

    limiter.check("user:documents", limit=2, window_seconds=60)
    limiter.check("user:documents", limit=2, window_seconds=60)

    with pytest.raises(HTTPException) as exc_info:
        limiter.check("user:documents", limit=2, window_seconds=60)

    assert exc_info.value.status_code == 429
    assert exc_info.value.headers == {"Retry-After": "60"}


def test_enforce_rate_limit_is_scoped_by_user(monkeypatch) -> None:
    limiter = InMemoryRateLimiter(clock=lambda: 100.0)
    monkeypatch.setattr("services.rate_limits.rate_limiter", limiter)
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("RATE_LIMIT_DOCUMENTS_REQUESTS", "1")

    enforce_rate_limit("user-a", "documents", default_requests=10)
    enforce_rate_limit("user-b", "documents", default_requests=10)

    with pytest.raises(HTTPException):
        enforce_rate_limit("user-a", "documents", default_requests=10)


def test_enforce_rate_limit_is_disabled_in_development(monkeypatch) -> None:
    limiter = InMemoryRateLimiter(clock=lambda: 100.0)
    monkeypatch.setattr("services.rate_limits.rate_limiter", limiter)
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("RATE_LIMIT_DOCUMENTS_REQUESTS", "1")

    for _ in range(5):
        enforce_rate_limit("user-a", "documents", default_requests=10)


def test_non_paid_rate_limits_remain_enabled_in_development(monkeypatch) -> None:
    limiter = InMemoryRateLimiter(clock=lambda: 100.0)
    monkeypatch.setattr("services.rate_limits.rate_limiter", limiter)
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("RATE_LIMIT_WS_TICKETS_REQUESTS", "1")

    enforce_rate_limit("user-a", "ws_tickets", default_requests=30)

    with pytest.raises(HTTPException):
        enforce_rate_limit("user-a", "ws_tickets", default_requests=30)
