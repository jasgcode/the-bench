from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from domain.auth.dependency import AuthenticatedUser, get_current_user, profile_seed_for
from services.cloud_state import (
    ArtifactSmokeUploadRequest,
    ArtifactSmokeUploadResponse,
    CloudStateNotConfiguredError,
    UserStateResponse,
    UserStateUpdate,
    get_user_state,
    update_user_state,
    upload_smoke_artifact,
)
from services.workos_directory import WorkOSDirectoryUnavailableError

router = APIRouter(prefix="/api", tags=["cloud-state"])


@router.get("/user-state/me")
def read_user_state(
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> UserStateResponse:
    # Seed the record from WorkOS on first touch so the persisted profile is the
    # authoritative identity (lazy — only fetched on a provisioning miss).
    # Temp outage sessions seed locally instead (they are not WorkOS users).
    try:
        response = get_user_state(user.id, seed=profile_seed_for(user))
    except WorkOSDirectoryUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return response


@router.put("/user-state/me")
def write_user_state(
    update: UserStateUpdate,
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> UserStateResponse:
    try:
        return update_user_state(user.id, update, seed=profile_seed_for(user))
    except WorkOSDirectoryUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/artifacts/smoke")
def create_artifact(
    request: ArtifactSmokeUploadRequest,
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> ArtifactSmokeUploadResponse:
    request.user_id = user.id
    try:
        return upload_smoke_artifact(request)
    except CloudStateNotConfiguredError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
