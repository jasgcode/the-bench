"""The bench-settings catalog for the setup form. Labels only; prompts stay in the engine."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from domain.auth.dependency import AuthenticatedUser, get_approved_user
from engine import get_engine
from engine.models import JudgeInstructionsResponse

router = APIRouter(prefix="/api/judge-instructions", tags=["judge-instructions"])


@router.get("")
def get_judge_instructions(
    _user: AuthenticatedUser = Depends(get_approved_user),  # noqa: B008
) -> JudgeInstructionsResponse:
    return get_engine().judge_instructions()
