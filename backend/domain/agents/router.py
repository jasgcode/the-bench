"""The judges a hearing may seat. The engine decides who they are."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from domain.auth.dependency import AuthenticatedUser, get_approved_user
from engine import get_engine
from engine.models import AgentsListResponse

router = APIRouter(prefix="/api/agents", tags=["agents"])


@router.get("")
def list_agents(
    _user: AuthenticatedUser = Depends(get_approved_user),  # noqa: B008
) -> AgentsListResponse:
    return get_engine().panel()
