from __future__ import annotations

import os

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from services.cloud_state import get_user_state
from services.rate_limits import enforce_rate_limit
from services.workos_directory import WorkOSDirectoryUnavailableError

from .dependency import (
    AuthenticatedUser,
    authorize_waitlist_access,
    get_current_user,
    is_workos_available,
    profile_seed_for,
)
from .websocket_tickets import websocket_ticket_store

router = APIRouter(prefix="/api/auth", tags=["auth"])


class AuthConfigResponse(BaseModel):
    # Serialized as `clientId` (FastAPI uses by-alias for response models) so the
    # browser SDK gets the camelCase key it expects.
    client_id: str = Field(serialization_alias="clientId")
    # Operator kill-switch state, so the SPA can lead with the outage fallback
    # instead of a dead WorkOS button. Regenerate the contract after changing.
    workos_available: bool = Field(serialization_alias="workosAvailable")


class WebSocketTicketRequest(BaseModel):
    session_id: str = Field(
        serialization_alias="sessionId",
        validation_alias="sessionId",
        min_length=1,
        max_length=128,
        pattern=r"^[A-Za-z0-9_-]+$",
    )


class WebSocketTicketResponse(BaseModel):
    ticket: str
    expires_in_seconds: int = Field(serialization_alias="expiresInSeconds")


@router.get("/config", response_model=AuthConfigResponse)
def auth_config() -> AuthConfigResponse:
    """Public: hands the browser the WorkOS client id so the SPA and the backend
    validate against a single source of truth (no duplicated VITE_ env var),
    plus the kill-switch state so the SPA can adapt while WorkOS is down."""
    return AuthConfigResponse(
        client_id=os.getenv("WORKOS_CLIENT_ID", ""),
        workos_available=is_workos_available(),
    )


@router.post("/ws-ticket", response_model=WebSocketTicketResponse)
def websocket_ticket(
    body: WebSocketTicketRequest,
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> WebSocketTicketResponse:
    """Exchange a bearer-authenticated HTTP request for a one-use WS ticket."""
    enforce_rate_limit(
        user.id,
        "ws_tickets",
        default_requests=30,
        default_window_seconds=300,
    )
    try:
        profile = get_user_state(user.id, seed=profile_seed_for(user))
    except WorkOSDirectoryUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    authorize_waitlist_access(user, approved=profile.user.approved)

    ticket = websocket_ticket_store.issue(user, body.session_id)
    return WebSocketTicketResponse(
        ticket=ticket,
        expires_in_seconds=websocket_ticket_store.ttl_seconds,
    )
