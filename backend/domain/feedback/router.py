"""Authenticated, bounded alpha feedback collection."""

from __future__ import annotations

import logging
import os
from typing import Literal

from anyio.to_thread import run_sync
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator

from domain.auth.dependency import AuthenticatedUser, get_current_user
from services.feedback_store import FeedbackRecord, save_feedback
from services.rate_limits import enforce_rate_limit

router = APIRouter(tags=["feedback"])

logger = logging.getLogger("the-bench.feedback")

FeedbackCategory = Literal["bug", "idea", "other"]

_MAX_USER_AGENT_CHARS = 300


class FeedbackContextRequest(BaseModel):
    route: str | None = Field(default=None, max_length=200)
    workspace_mode: str | None = Field(default=None, max_length=40)


class FeedbackRequest(BaseModel):
    category: FeedbackCategory
    message: str = Field(min_length=1, max_length=4_000)
    context: FeedbackContextRequest | None = None

    @field_validator("message")
    @classmethod
    def _strip_required_message(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Feedback message cannot be blank")
        return stripped


class FeedbackContactResponse(BaseModel):
    """The maintainer address for the "email it directly" fallback.

    Served from the backend rather than inlined into the SPA: a `VITE_` value is
    baked into the public JS bundle at build time, where address harvesters read
    it. Behind auth it is not secret -- any signed-in tester can read it off the
    network tab -- but it is no longer scrapeable by anonymous bots, which is the
    actual threat here.
    """

    email: str | None = None


class FeedbackResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    created_at: str = Field(alias="createdAt")


@router.get("/api/feedback/contact", dependencies=[Depends(get_current_user)])
def feedback_contact() -> FeedbackContactResponse:
    """Deliberately gated on `get_current_user`, not `get_approved_user`.

    This mirrors the POST below. A waitlisted account is blocked from the
    product but must still be able to report that it cannot get in, which is
    exactly the feedback worth hearing during an alpha.
    """
    email = os.getenv("FEEDBACK_CONTACT_EMAIL", "").strip()
    return FeedbackContactResponse(email=email or None)


@router.post("/api/feedback", status_code=201)
async def submit_feedback(
    request: FeedbackRequest,
    http_request: Request,
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> FeedbackResponse:
    enforce_rate_limit(user.id, "feedback", default_requests=10)
    context = request.context
    record = FeedbackRecord(
        user_id=user.id,
        email=user.email,
        category=request.category,
        message=request.message,
        route=context.route if context else None,
        workspace_mode=context.workspace_mode if context else None,
        user_agent=(http_request.headers.get("user-agent") or "")[:_MAX_USER_AGENT_CHARS],
    )
    try:
        # The Cosmos SDK is sync; keep the event loop free like the auth
        # dependency does for profile lookups.
        saved = await run_sync(save_feedback, record)
    except Exception as exc:
        logger.warning("[feedback] store failed for user %s: %s", user.id, exc)
        raise HTTPException(
            status_code=502,
            detail="Feedback could not be stored right now. Please try again or email it instead.",
        ) from exc
    logger.info(
        "[feedback] stored %s category=%s chars=%d for user %s",
        saved.id,
        saved.category,
        len(saved.message),
        user.id,
    )
    return FeedbackResponse(id=saved.id, createdAt=saved.created_at)
