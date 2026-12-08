"""Per-user court guides: CRUD, ownership isolation, bounds, and effective-guide resolution."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from domain.auth.dependency import AuthenticatedUser
from domain.court_guides import router as court_router
from services import court_guide_overrides as overrides
from services.court_guide_overrides import (
    MAX_CUSTOM_COURTS,
    CourtGuideFields,
    CourtGuideNotFoundError,
    CustomCourtLimitError,
    LocalCourtGuideStore,
    create_custom_court,
    default_fields,
    effective_court_guide,
    effective_court_guides,
    reset_court_guide,
    save_court_guide,
)
from services.court_guides import default_court_guides

ALICE = "user_alice"
BOB = "user_bob"


def _user(user_id: str) -> AuthenticatedUser:
    return AuthenticatedUser(
        id=user_id, email=f"{user_id}@example.test", session_id="s", org_id=None
    )


def _fields(**changes: Any) -> CourtGuideFields:
    base = default_fields(default_court_guides().get("federal_court_of_appeals"))
    return base.model_copy(update=changes)


@pytest.fixture
def store(tmp_path) -> LocalCourtGuideStore:
    return LocalCourtGuideStore(tmp_path)


@pytest.fixture
def routed_store(store: LocalCourtGuideStore, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(court_router, "enforce_rate_limit", lambda *a, **k: None)
    overrides.set_court_guide_store(store)
    yield store
    overrides.set_court_guide_store(None)


# ── CRUD ──────────────────────────────────────────────────────────────────


def test_untouched_courts_are_the_shipped_draft(store: LocalCourtGuideStore) -> None:
    courts = effective_court_guides(ALICE, store=store)

    assert [court.id for court in courts] == [c.id for c in default_court_guides().courts]
    assert {court.origin for court in courts} == {"default"}
    assert all(court.draft for court in courts)


def test_editing_a_shipped_court_makes_it_your_version(store: LocalCourtGuideStore) -> None:
    saved = save_court_guide(
        ALICE,
        "federal_court_of_appeals",
        _fields(name="Ninth Circuit practice", introduce="do_not"),
        store=store,
    )

    assert saved.origin == "customized"
    assert saved.id == "federal_court_of_appeals"
    assert saved.updated_at
    court = effective_court_guide(ALICE, "federal_court_of_appeals", store=store)
    assert (court.name, court.introduce, court.origin) == (
        "Ninth Circuit practice",
        "do_not",
        "customized",
    )
    # The shared introduction patterns still come from the TOML.
    assert court.introduces("My name is Ada Lovelace and I represent the appellant.")


def test_reset_restores_the_shipped_draft_and_is_idempotent(store: LocalCourtGuideStore) -> None:
    save_court_guide(ALICE, "us_supreme_court", _fields(salutation="Hello."), store=store)

    reset_court_guide(ALICE, "us_supreme_court", store=store)
    reset_court_guide(ALICE, "us_supreme_court", store=store)

    court = effective_court_guide(ALICE, "us_supreme_court", store=store)
    assert court.origin == "default"
    assert court.salutation == default_court_guides().get("us_supreme_court").salutation


def test_custom_court_lifecycle(store: LocalCourtGuideStore) -> None:
    created = create_custom_court(ALICE, _fields(name="Texas Supreme Court"), store=store)
    assert created.origin == "custom"
    assert created.id.startswith("custom_")

    updated = save_court_guide(
        ALICE, created.id, _fields(name="Supreme Court of Texas"), store=store
    )
    assert updated.name == "Supreme Court of Texas"
    names = [court.name for court in effective_court_guides(ALICE, store=store)]
    assert names[-1] == "Supreme Court of Texas"

    reset_court_guide(ALICE, created.id, store=store)
    assert all(c.id != created.id for c in effective_court_guides(ALICE, store=store))
    with pytest.raises(CourtGuideNotFoundError):
        reset_court_guide(ALICE, created.id, store=store)


def test_unknown_courts_cannot_be_saved_or_reset(store: LocalCourtGuideStore) -> None:
    with pytest.raises(CourtGuideNotFoundError):
        save_court_guide(ALICE, "court_of_the_moon", _fields(), store=store)
    with pytest.raises(CourtGuideNotFoundError):
        save_court_guide(ALICE, "custom_0123456789ab", _fields(), store=store)
    with pytest.raises(CourtGuideNotFoundError):
        reset_court_guide(ALICE, "court_of_the_moon", store=store)


# ── Ownership ─────────────────────────────────────────────────────────────


def test_one_users_edits_never_reach_another_user(store: LocalCourtGuideStore) -> None:
    save_court_guide(ALICE, "us_supreme_court", _fields(introduce="required"), store=store)
    mine = create_custom_court(ALICE, _fields(name="Alice's court"), store=store)

    bob_courts = effective_court_guides(BOB, store=store)
    assert {court.origin for court in bob_courts} == {"default"}
    assert all(court.id != mine.id for court in bob_courts)
    assert effective_court_guide(BOB, "us_supreme_court", store=store).introduce == "do_not"
    # Bob naming Alice's court id gets the default court, not her guide.
    assert effective_court_guide(BOB, mine.id, store=store).origin == "default"
    # And cannot edit or delete it.
    with pytest.raises(CourtGuideNotFoundError):
        save_court_guide(BOB, mine.id, _fields(name="hijacked"), store=store)
    with pytest.raises(CourtGuideNotFoundError):
        reset_court_guide(BOB, mine.id, store=store)
    assert effective_court_guide(ALICE, mine.id, store=store).name == "Alice's court"


def test_routes_scope_every_call_to_the_authenticated_user(routed_store) -> None:
    created = court_router.add_court_guide(_fields(name="Ninth Circuit"), _user(ALICE))

    alice = court_router.list_court_guides(_user(ALICE))
    bob = court_router.list_court_guides(_user(BOB))
    assert created.id in {court.id for court in alice.courts}
    assert created.id not in {court.id for court in bob.courts}
    assert alice.customizations_available is True

    with pytest.raises(HTTPException) as denied:
        court_router.update_court_guide(_fields(), created.id, _user(BOB))
    assert denied.value.status_code == 404
    with pytest.raises(HTTPException) as denied:
        court_router.delete_court_guide(created.id, _user(BOB))
    assert denied.value.status_code == 404

    court_router.update_court_guide(_fields(clock="Stop."), "state_appellate", _user(ALICE))
    entry = next(
        c for c in court_router.list_court_guides(_user(ALICE)).courts if c.id == "state_appellate"
    )
    assert (entry.origin, entry.clock) == ("customized", "Stop.")
    assert court_router.delete_court_guide("state_appellate", _user(ALICE)).status_code == 204


# ── Bounds ────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "changes",
    [
        {"name": ""},
        {"name": "x" * 121},
        {"salutation": "x" * 301},
        {"introduction": "x" * 801},
        {"introduce": "sometimes"},
        {"avoid": ["x"] * 13},
        {"avoid": ["x" * 201]},
        {"sources": ["x"] * 9},
        {"clock": "   "},
    ],
)
def test_guide_fields_are_bounded(changes: dict[str, Any]) -> None:
    data = {**_fields().model_dump(), **changes}
    with pytest.raises(ValidationError):
        CourtGuideFields.model_validate(data)


def test_guide_fields_refuse_unknown_keys() -> None:
    data = {**_fields().model_dump(), "draft": False}
    with pytest.raises(ValidationError):
        CourtGuideFields.model_validate(data)
    data = {**_fields().model_dump(), "introduction_patterns": [".*"]}
    with pytest.raises(ValidationError):
        CourtGuideFields.model_validate(data)


def test_custom_courts_are_capped(store: LocalCourtGuideStore, routed_store) -> None:
    for index in range(MAX_CUSTOM_COURTS):
        create_custom_court(ALICE, _fields(name=f"Court {index}"), store=store)
    with pytest.raises(CustomCourtLimitError):
        create_custom_court(ALICE, _fields(name="One too many"), store=store)
    with pytest.raises(HTTPException) as refused:
        court_router.add_court_guide(_fields(name="One too many"), _user(ALICE))
    assert refused.value.status_code == 409
    # The cap is per user.
    assert create_custom_court(BOB, _fields(name="Bob's first"), store=store).origin == "custom"


# ── Resolution when things go wrong ──────────────────────────────────────


class _BrokenStore(LocalCourtGuideStore):
    def get(self, user_id: str, court_id: str):
        raise ConnectionError("cosmos down")

    def list_guides(self, user_id: str):
        raise ConnectionError("cosmos down")


def test_a_store_outage_falls_back_to_the_shipped_guide(tmp_path) -> None:
    court = effective_court_guide(ALICE, "us_supreme_court", store=_BrokenStore(tmp_path))
    assert (court.id, court.origin) == ("us_supreme_court", "default")


def test_the_picker_still_lists_shipped_courts_during_an_outage(tmp_path) -> None:
    overrides.set_court_guide_store(_BrokenStore(tmp_path))
    try:
        response = court_router.list_court_guides(_user(ALICE))
    finally:
        overrides.set_court_guide_store(None)
    assert response.customizations_available is False
    assert {court.origin for court in response.courts} == {"default"}


def test_an_unreadable_stored_guide_is_skipped_without_logging_it(
    store: LocalCourtGuideStore, caplog: pytest.LogCaptureFixture
) -> None:
    secret = _fields(salutation="SECRET-SALUTATION")
    save_court_guide(ALICE, "us_supreme_court", secret, store=store)
    path = store._path(ALICE, "us_supreme_court")
    path.write_text(
        path.read_text().replace('"introduce": "required"', '"introduce": "maybe"'),
        encoding="utf-8",
    )

    court = effective_court_guide(ALICE, "us_supreme_court", store=store)

    assert court.origin == "default"
    assert "SECRET-SALUTATION" not in caplog.text


def test_a_hearing_with_no_court_picked_uses_the_users_version_of_the_default(
    store: LocalCourtGuideStore,
) -> None:
    default_id = default_court_guides().default
    save_court_guide(ALICE, default_id, _fields(name="My default court"), store=store)

    for court_id in (None, "court_of_the_moon", "custom_0123456789ab"):
        court = effective_court_guide(ALICE, court_id, store=store)
        assert (court.id, court.name, court.origin) == (
            default_id,
            "My default court",
            "customized",
        )
    assert effective_court_guide(BOB, None, store=store).origin == "default"
