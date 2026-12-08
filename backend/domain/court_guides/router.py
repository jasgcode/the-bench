"""Auth-scoped court guides: the shipped draft plus the caller's own versions.

Every route keys on the authenticated WorkOS subject; the client never names a
user. Orchestration lives in ``services/court_guide_overrides.py``.
"""

from __future__ import annotations

import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Response
from pydantic import BaseModel

from domain.auth.dependency import AuthenticatedUser, get_current_user
from services.court_guide_overrides import (
    MAX_CUSTOM_COURTS,
    CourtGuideFields,
    CourtGuideNotFoundError,
    CustomCourtLimitError,
    create_custom_court,
    effective_court_guides,
    reset_court_guide,
    save_court_guide,
)
from services.court_guides import CourtGuide, default_court_guides
from services.rate_limits import enforce_rate_limit

router = APIRouter(prefix="/api/court-guides", tags=["court-guides"])
logger = logging.getLogger("the-bench.court_guides")

_COURT_ID = Path(min_length=1, max_length=64, pattern=r"^[a-z0-9][a-z0-9_-]{0,63}$")


class CourtGuideEntry(BaseModel):
    """One court's Section 6 protocol as this user sees it."""

    id: str
    # default: the shipped draft. customized: the user's edit of a shipped
    # court. custom: a court the user added.
    origin: Literal["default", "customized", "custom"]
    draft: bool
    reviewed_by: str
    updated_at: str
    name: str
    introduce: Literal["do_not", "required", "customary"]
    salutation: str
    introduction: str
    rebuttal: str
    bench_title: str
    presiding: str
    avoid: list[str]
    clock: str
    rebuttal_conduct: str
    sources: list[str]


class CourtGuidesResponse(BaseModel):
    default: str
    courts: list[CourtGuideEntry]
    max_custom_courts: int
    # False when the user's versions could not be read; the list is the shipped guide.
    customizations_available: bool


def _entry(court: CourtGuide) -> CourtGuideEntry:
    return CourtGuideEntry(
        id=court.id,
        origin=court.origin,
        draft=court.draft,
        reviewed_by=court.reviewed_by,
        updated_at=court.updated_at,
        name=court.name,
        introduce=court.introduce,
        salutation=court.salutation,
        introduction=court.introduction,
        rebuttal=court.rebuttal,
        bench_title=court.bench_title,
        presiding=court.presiding,
        avoid=list(court.avoid),
        clock=court.clock,
        rebuttal_conduct=court.rebuttal_conduct,
        sources=list(court.sources),
    )


def _guide_unreadable(exc: Exception) -> HTTPException:
    logger.warning("[court-guides] shipped guide unreadable: %s", exc)
    return HTTPException(status_code=503, detail="The court guide could not be read.")


def _store_unavailable(user: AuthenticatedUser, exc: Exception) -> HTTPException:
    logger.warning("[court-guides] store failed for user %s: %s", user.id, type(exc).__name__)
    return HTTPException(
        status_code=503, detail="Your court rules could not be saved right now. Try again."
    )


@router.get("")
def list_court_guides(
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> CourtGuidesResponse:
    """The courts a hearing can be argued in, with this user's versions applied."""
    try:
        defaults = default_court_guides()
    except (OSError, ValueError) as exc:
        raise _guide_unreadable(exc) from exc
    available = True
    try:
        courts = effective_court_guides(user.id)
    except Exception as exc:
        # A store outage must not hide the picker: serve the shipped guide.
        logger.warning(
            "[court-guides] store unavailable for user %s: %s", user.id, type(exc).__name__
        )
        courts, available = list(defaults.courts), False
    return CourtGuidesResponse(
        default=defaults.default,
        courts=[_entry(court) for court in courts],
        max_custom_courts=MAX_CUSTOM_COURTS,
        customizations_available=available,
    )


@router.post("", status_code=201)
def add_court_guide(
    fields: CourtGuideFields,
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> CourtGuideEntry:
    """Add a court of the caller's own."""
    enforce_rate_limit(user.id, "court-guides", default_requests=60)
    try:
        return _entry(create_custom_court(user.id, fields))
    except CustomCourtLimitError as exc:
        raise HTTPException(
            status_code=409,
            detail=f"You can add up to {MAX_CUSTOM_COURTS} courts of your own.",
        ) from exc
    except (OSError, ValueError) as exc:
        raise _guide_unreadable(exc) from exc
    except Exception as exc:
        raise _store_unavailable(user, exc) from exc


@router.put("/{court_id}")
def update_court_guide(
    fields: CourtGuideFields,
    court_id: str = _COURT_ID,
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> CourtGuideEntry:
    """Save the caller's version of a shipped court, or edit one of their own courts."""
    enforce_rate_limit(user.id, "court-guides", default_requests=60)
    try:
        return _entry(save_court_guide(user.id, court_id, fields))
    except CourtGuideNotFoundError as exc:
        raise HTTPException(status_code=404, detail="No such court.") from exc
    except (OSError, ValueError) as exc:
        raise _guide_unreadable(exc) from exc
    except Exception as exc:
        raise _store_unavailable(user, exc) from exc


@router.delete("/{court_id}", status_code=204)
def delete_court_guide(
    court_id: str = _COURT_ID,
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> Response:
    """Reset a shipped court to the default, or delete one of the caller's own courts."""
    enforce_rate_limit(user.id, "court-guides", default_requests=60)
    try:
        reset_court_guide(user.id, court_id)
    except CourtGuideNotFoundError as exc:
        raise HTTPException(status_code=404, detail="No such court.") from exc
    except (OSError, ValueError) as exc:
        raise _guide_unreadable(exc) from exc
    except Exception as exc:
        raise _store_unavailable(user, exc) from exc
    return Response(status_code=204)
