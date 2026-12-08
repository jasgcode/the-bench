from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from domain.auth.dependency import AuthenticatedUser, get_current_user
from services.session_store import (
    SessionAlreadyExistsError,
    SessionConflictError,
    SessionCreate,
    SessionNotFoundError,
    SessionRecord,
    SessionUpdate,
    create_session,
    delete_session,
    get_session,
    list_sessions,
    update_session,
)

router = APIRouter(prefix="/api/sessions", tags=["sessions"])


@router.get("", response_model=list[SessionRecord])
def read_sessions(
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> list[SessionRecord]:
    # The list view is metadata-only; drop per-row content so a sidebar fetch
    # never drags full transcripts. Use GET /{session_id} for the full record.
    return [s.model_copy(update={"content": None}) for s in list_sessions(user.id)]


@router.get("/{session_id}", response_model=SessionRecord)
def read_session(
    session_id: str,
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> SessionRecord:
    try:
        return get_session(user.id, session_id)
    except SessionNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Session not found") from exc


@router.post("", response_model=SessionRecord)
def add_session(
    body: SessionCreate,
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> SessionRecord:
    try:
        return create_session(user.id, body)
    except SessionAlreadyExistsError as exc:
        raise HTTPException(status_code=409, detail="Session already exists") from exc


@router.patch("/{session_id}", response_model=SessionRecord)
def patch_session(
    session_id: str,
    body: SessionUpdate,
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> SessionRecord:
    try:
        return update_session(user.id, session_id, body)
    except SessionNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Session not found") from exc
    except SessionConflictError as exc:
        raise HTTPException(
            status_code=409, detail="Session was modified concurrently, retry"
        ) from exc


@router.delete("/{session_id}", status_code=204)
def remove_session(
    session_id: str,
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> None:
    try:
        delete_session(user.id, session_id)
    except SessionNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Session not found") from exc
