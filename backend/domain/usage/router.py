from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from domain.auth.dependency import AuthenticatedUser, get_current_user
from services.usage_quota import (
    QUOTA_ACTIONS,
    current_window_key,
    limit_for,
    usage_snapshot,
    window_resets_at,
)

router = APIRouter(prefix="/api", tags=["usage"])


class UsageCounterResponse(BaseModel):
    action: str
    used: int
    limit: int


class UsageResponse(BaseModel):
    unlimited: bool
    window: str
    resets_at: datetime
    counters: list[UsageCounterResponse]


@router.get("/usage")
def read_usage(
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> UsageResponse:
    """The caller's own quota state. Never exposes another user's counters."""
    unlimited, counts = usage_snapshot(user)
    counters = (
        []
        if unlimited
        else [
            UsageCounterResponse(action=action, used=counts.get(action, 0), limit=limit_for(action))
            for action in QUOTA_ACTIONS
        ]
    )
    return UsageResponse(
        unlimited=unlimited,
        window=current_window_key(),
        resets_at=window_resets_at(),
        counters=counters,
    )
