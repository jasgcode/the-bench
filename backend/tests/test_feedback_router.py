from types import SimpleNamespace

import anyio
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from domain.feedback.router import (
    FeedbackContextRequest,
    FeedbackRequest,
    feedback_contact,
    submit_feedback,
)
from services.feedback_store import FeedbackRecord


def test_feedback_request_bounds_message_length() -> None:
    with pytest.raises(ValidationError):
        FeedbackRequest(category="bug", message="x" * 4_001)

    with pytest.raises(ValidationError):
        FeedbackRequest(category="bug", message="   ")

    bad_category = "shout-out"
    with pytest.raises(ValidationError):
        FeedbackRequest(category=bad_category, message="legit message")  # ty: ignore[invalid-argument-type]

    request = FeedbackRequest(
        category="idea",
        message="  The sidebar collapse key should be ⌘B  ",
    )
    assert request.message == "The sidebar collapse key should be ⌘B"


def test_feedback_route_limits_then_stores_with_context(monkeypatch) -> None:
    calls = []

    def fake_rate_limit(user_id: str, action: str, **kwargs) -> None:
        calls.append(("rate", user_id, action))

    def fake_save(record: FeedbackRecord) -> FeedbackRecord:
        calls.append(("save", record))
        return record

    router_module = __import__("domain.feedback.router", fromlist=["submit_feedback"])
    monkeypatch.setattr(router_module, "enforce_rate_limit", fake_rate_limit)
    monkeypatch.setattr(router_module, "save_feedback", fake_save)

    request = FeedbackRequest(
        category="bug",
        message="The judge interrupted before I finished.",
        context=FeedbackContextRequest(route="/hearing/abc", workspace_mode="hearing"),
    )
    http_request = SimpleNamespace(headers={"user-agent": "x" * 400})
    response = anyio.run(
        submit_feedback,
        request,
        http_request,
        SimpleNamespace(id="user-42", email="counsel@example.com"),
    )

    assert response.id.startswith("feedback_")
    assert response.created_at
    rate_call, save_call = calls
    assert rate_call == ("rate", "user-42", "feedback")
    record: FeedbackRecord = save_call[1]
    assert record.user_id == "user-42"
    assert record.email == "counsel@example.com"
    assert record.category == "bug"
    assert record.message == "The judge interrupted before I finished."
    assert record.route == "/hearing/abc"
    assert record.workspace_mode == "hearing"
    assert record.user_agent == "x" * 300


def test_feedback_route_degrades_to_502_when_storage_fails(monkeypatch) -> None:
    def failing_save(record: FeedbackRecord) -> FeedbackRecord:
        raise RuntimeError("cosmos down")

    router_module = __import__("domain.feedback.router", fromlist=["submit_feedback"])
    monkeypatch.setattr(router_module, "enforce_rate_limit", lambda *a, **k: None)
    monkeypatch.setattr(router_module, "save_feedback", failing_save)

    request = FeedbackRequest(category="other", message="Something feels slow.")
    with pytest.raises(HTTPException) as exc_info:
        anyio.run(
            submit_feedback,
            request,
            SimpleNamespace(headers={"user-agent": "test-agent"}),
            SimpleNamespace(id="user-1", email="user@example.com"),
        )

    assert exc_info.value.status_code == 502


def test_feedback_contact_serves_the_configured_address(monkeypatch) -> None:
    monkeypatch.setenv("FEEDBACK_CONTACT_EMAIL", "  maintainer@example.test  ")
    assert feedback_contact().email == "maintainer@example.test"


def test_feedback_contact_is_none_when_unset(monkeypatch) -> None:
    """Unset and blank both mean "no fallback", not an empty mailto.

    The SPA hides the email button on None. Returning "" instead would render a
    `mailto:?subject=...` link that opens a blank compose window.
    """
    monkeypatch.delenv("FEEDBACK_CONTACT_EMAIL", raising=False)
    assert feedback_contact().email is None

    monkeypatch.setenv("FEEDBACK_CONTACT_EMAIL", "   ")
    assert feedback_contact().email is None
