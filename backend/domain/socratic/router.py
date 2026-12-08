"""Authenticated, bounded Socratic tutoring. The engine writes the questions."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from domain.auth.dependency import AuthenticatedUser, get_current_user
from engine import EngineError, EngineUnavailableError, get_engine
from engine.models import SocraticFocus, SocraticTurn, TutorSource
from services.rate_limits import enforce_rate_limit
from services.usage_quota import enforce_usage_quota

router = APIRouter(prefix="/api/socratic", tags=["socratic"])


class SocraticExchangeRequest(BaseModel):
    question: str = Field(min_length=3, max_length=1_000)
    answer: str = Field(min_length=1, max_length=4_000)
    feedback: str | None = Field(default=None, max_length=1_200)

    @field_validator("question", "answer")
    @classmethod
    def _strip_required_text(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Socratic study text cannot be blank")
        return stripped


class SocraticRespondRequest(BaseModel):
    topic: str = Field(min_length=3, max_length=500)
    focus: SocraticFocus
    acknowledged_policy: bool
    exchanges: list[SocraticExchangeRequest] = Field(default_factory=list, max_length=8)

    @field_validator("topic")
    @classmethod
    def _strip_topic(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Socratic topic cannot be blank")
        return stripped


class SocraticRespondResponse(BaseModel):
    feedback: str | None
    question: str
    source: TutorSource


@router.post("/respond")
async def respond(
    request: SocraticRespondRequest,
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> SocraticRespondResponse:
    if not request.acknowledged_policy:
        raise HTTPException(status_code=422, detail="The data-use acknowledgement is required")
    enforce_rate_limit(user.id, "socratic", default_requests=30)
    await enforce_usage_quota(user, "socratic")

    turns = [
        SocraticTurn(question=e.question, answer=e.answer, feedback=e.feedback)
        for e in request.exchanges
    ]
    try:
        reply = await get_engine().socratic_reply(request.topic, request.focus, turns)
    except EngineUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except EngineError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return SocraticRespondResponse(
        feedback=reply.feedback, question=reply.question, source=reply.source
    )
