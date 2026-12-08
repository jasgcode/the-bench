"""Per-user court guides: a user's own version of a shipped court, or a court they added.

``config/court_guides.toml`` stays the default for everyone. During the alpha
the shipped guide is an unreviewed draft, so each user may edit any court's
guide for themselves or add their own court ("9th Circuit"). Those edits are
documents of ``kind = "court-guide"`` in the existing ``user-state`` Cosmos
container, partitioned on ``/userId`` like usage counters and feedback, so one
user's guide never reaches another user's hearing. The local mock writes JSON
under ``.local_cloud/court_guides/``.

An engine that scores against a guide should resolve it once, when the
hearing's ``config`` frame arrives (``effective_court_guide``), so an edit
mid-hearing does not change what the hearing is scored against.

The introduction patterns stay shared from the TOML; users edit the rule
(``introduce``), never the regular expressions.

Guide text is user content: logs carry user and court ids, counts, and status
only.
"""

from __future__ import annotations

import json
import logging
import re
import secrets
import threading
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any, Literal

from azure.core.exceptions import ResourceNotFoundError
from azure.cosmos import CosmosClient, PartitionKey
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError

from services.cloud_state import (
    CosmosConfig,
    _local_cloud_root,
    _resolve_cosmos_backend,
    _safe_path_part,
)
from services.court_guides import CourtGuide, CourtGuides, default_court_guides

logger = logging.getLogger("the-bench.court_guides")

COURT_GUIDE_KIND = "court-guide"
# How many courts of their own one user may add, on top of editing every
# shipped court. Keeps one partition's guide documents small and the picker usable.
MAX_CUSTOM_COURTS = 20
_CUSTOM_ID = re.compile(r"^custom_[a-f0-9]{12}$")

_Line = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
_Source = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


class CourtGuideFields(BaseModel):
    """The editable part of a court guide. Every field is bounded."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=120)
    introduce: Literal["do_not", "required", "customary"]
    salutation: str = Field(min_length=1, max_length=300)
    introduction: str = Field(min_length=1, max_length=800)
    rebuttal: str = Field(min_length=1, max_length=800)
    bench_title: str = Field(min_length=1, max_length=400)
    presiding: str = Field(min_length=1, max_length=400)
    avoid: list[_Line] = Field(default_factory=list, max_length=12)
    clock: str = Field(min_length=1, max_length=800)
    rebuttal_conduct: str = Field(default="", max_length=800)
    sources: list[_Source] = Field(default_factory=list, max_length=8)


@dataclass(frozen=True, slots=True)
class StoredCourtGuide:
    court_id: str
    fields: CourtGuideFields
    created_at: str
    updated_at: str


class CourtGuideNotFoundError(LookupError):
    pass


class CustomCourtLimitError(RuntimeError):
    pass


def _now() -> str:
    return datetime.now(UTC).isoformat()


def is_custom_court_id(court_id: str) -> bool:
    return bool(_CUSTOM_ID.match(court_id))


def _document_id(court_id: str) -> str:
    return f"{COURT_GUIDE_KIND}:{court_id}"


def _document(user_id: str, stored: StoredCourtGuide) -> dict[str, Any]:
    return {
        "id": _document_id(stored.court_id),
        "userId": user_id,
        "kind": COURT_GUIDE_KIND,
        "courtId": stored.court_id,
        "guide": stored.fields.model_dump(mode="json"),
        "createdAt": stored.created_at,
        "updatedAt": stored.updated_at,
    }


def _from_document(user_id: str, raw: dict[str, Any]) -> StoredCourtGuide | None:
    """A stored guide, or None for a document that no longer validates."""
    try:
        return StoredCourtGuide(
            court_id=str(raw["courtId"]),
            fields=CourtGuideFields.model_validate(raw["guide"]),
            created_at=str(raw.get("createdAt", "")),
            updated_at=str(raw.get("updatedAt", "")),
        )
    except (KeyError, TypeError, ValidationError):
        # Never log the document: it is the user's text.
        logger.warning("[court-guides] skipped an unreadable guide for user %s", user_id)
        return None


class CosmosCourtGuideStore:
    def __init__(self, config: CosmosConfig | None = None) -> None:
        self.config = config or CosmosConfig.from_env()
        self._container: Any | None = None

    def list_guides(self, user_id: str) -> list[StoredCourtGuide]:
        items = self._get_container().query_items(
            query="SELECT * FROM c WHERE c.userId = @uid AND c.kind = @kind",
            parameters=[
                {"name": "@uid", "value": user_id},
                {"name": "@kind", "value": COURT_GUIDE_KIND},
            ],
            partition_key=user_id,
        )
        found = (_from_document(user_id, item) for item in items)
        return sorted((item for item in found if item), key=lambda item: item.created_at)

    def get(self, user_id: str, court_id: str) -> StoredCourtGuide | None:
        try:
            raw = self._get_container().read_item(
                item=_document_id(court_id), partition_key=user_id
            )
        except ResourceNotFoundError:
            return None
        return _from_document(user_id, raw)

    def put(self, user_id: str, stored: StoredCourtGuide) -> None:
        self._get_container().upsert_item(_document(user_id, stored))

    def delete(self, user_id: str, court_id: str) -> bool:
        try:
            self._get_container().delete_item(item=_document_id(court_id), partition_key=user_id)
        except ResourceNotFoundError:
            return False
        return True

    def _get_container(self) -> Any:
        if self._container is None:
            client = CosmosClient(self.config.endpoint, credential=self.config.key)
            database: Any = client.create_database_if_not_exists(self.config.database)
            self._container = database.create_container_if_not_exists(
                id=self.config.container,
                partition_key=PartitionKey(path="/userId"),
            )
        return self._container


class LocalCourtGuideStore:
    def __init__(self, root: Path | None = None) -> None:
        self.root = root or _local_cloud_root()
        # Sync routes run in a threadpool; serialize file access.
        self._lock = threading.Lock()

    def list_guides(self, user_id: str) -> list[StoredCourtGuide]:
        with self._lock:
            user_dir = self._user_dir(user_id)
            if not user_dir.exists():
                return []
            found = [
                _from_document(user_id, json.loads(path.read_text(encoding="utf-8")))
                for path in user_dir.glob("*.json")
            ]
        return sorted((item for item in found if item), key=lambda item: item.created_at)

    def get(self, user_id: str, court_id: str) -> StoredCourtGuide | None:
        with self._lock:
            path = self._path(user_id, court_id)
            if not path.exists():
                return None
            raw = json.loads(path.read_text(encoding="utf-8"))
        return _from_document(user_id, raw)

    def put(self, user_id: str, stored: StoredCourtGuide) -> None:
        with self._lock:
            path = self._path(user_id, stored.court_id)
            path.parent.mkdir(parents=True, exist_ok=True)
            document = {**_document(user_id, stored), "backend": "local_mock"}
            path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")

    def delete(self, user_id: str, court_id: str) -> bool:
        with self._lock:
            path = self._path(user_id, court_id)
            if not path.exists():
                return False
            path.unlink()
            return True

    def _user_dir(self, user_id: str) -> Path:
        return self.root / "court_guides" / _safe_path_part(user_id)

    def _path(self, user_id: str, court_id: str) -> Path:
        return self._user_dir(user_id) / f"{_safe_path_part(court_id)}.json"


CourtGuideStore = CosmosCourtGuideStore | LocalCourtGuideStore

_STORE_LOCK = threading.Lock()
_STORE: CourtGuideStore | None = None


def get_court_guide_store() -> CourtGuideStore:
    """The store that matches the user-state backend (Cosmos, or the local mock)."""
    global _STORE
    with _STORE_LOCK:
        if _STORE is None:
            backend = _resolve_cosmos_backend()
            _STORE = CosmosCourtGuideStore() if backend == "azure" else LocalCourtGuideStore()
        return _STORE


def set_court_guide_store(store: CourtGuideStore | None) -> None:
    """Swap the store (tests), or drop it so the next call reselects."""
    global _STORE
    with _STORE_LOCK:
        _STORE = store


# ── Effective guides ─────────────────────────────────────────────────────


def default_fields(court: CourtGuide) -> CourtGuideFields:
    return CourtGuideFields(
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


def _apply(
    base: CourtGuide, stored: StoredCourtGuide, origin: Literal["customized", "custom"]
) -> CourtGuide:
    fields = stored.fields
    return replace(
        base,
        id=stored.court_id,
        name=fields.name,
        # The user's version is unreviewed too; ``origin`` is what the UI shows.
        draft=True,
        reviewed_by="",
        introduce=fields.introduce,
        salutation=fields.salutation,
        introduction=fields.introduction,
        rebuttal=fields.rebuttal,
        bench_title=fields.bench_title,
        presiding=fields.presiding,
        avoid=tuple(fields.avoid),
        clock=fields.clock,
        rebuttal_conduct=fields.rebuttal_conduct,
        sources=tuple(fields.sources),
        origin=origin,
        updated_at=stored.updated_at,
    )


def _merge(defaults: CourtGuides, stored: list[StoredCourtGuide]) -> list[CourtGuide]:
    by_id = {item.court_id: item for item in stored}
    template = defaults.get(defaults.default)
    merged = [
        _apply(court, by_id[court.id], "customized") if court.id in by_id else court
        for court in defaults.courts
    ]
    merged += [
        _apply(template, item, "custom") for item in stored if is_custom_court_id(item.court_id)
    ]
    return merged


def effective_court_guides(
    user_id: str, *, store: CourtGuideStore | None = None
) -> list[CourtGuide]:
    """Every court this user can argue in: shipped courts (with their edits), then theirs.

    Raises ``OSError``/``ValueError`` when the shipped TOML is unreadable, and
    whatever the store raises when it is unavailable.
    """
    defaults = default_court_guides()
    return _merge(defaults, (store or get_court_guide_store()).list_guides(user_id))


def effective_court_guide(
    user_id: str, court_id: str | None, *, store: CourtGuideStore | None = None
) -> CourtGuide:
    """The guide a hearing for *user_id* in *court_id* is scored against.

    Falls back to the shipped guide (or the default court) when the user has
    no version, the id is unknown, or the store is unavailable: a durable-store
    failure never blocks a hearing. Raises only when the shipped TOML is unreadable.
    """
    defaults = default_court_guides()
    store = store or get_court_guide_store()

    def stored_for(target: str) -> StoredCourtGuide | None:
        try:
            return store.get(user_id, target)
        except Exception as exc:
            logger.warning(
                "[court-guides] store unavailable for user %s; using the shipped guide: %s",
                user_id,
                type(exc).__name__,
            )
            return None

    if court_id and is_custom_court_id(court_id):
        stored = stored_for(court_id)
        if stored is not None:
            return _apply(defaults.get(defaults.default), stored, "custom")
    # No court, an unknown one, or someone else's: the default court, which
    # may itself carry this user's version.
    shipped = defaults.get(court_id)
    stored = stored_for(shipped.id)
    return _apply(shipped, stored, "customized") if stored is not None else shipped


# ── Edits ────────────────────────────────────────────────────────────────


def save_court_guide(
    user_id: str,
    court_id: str,
    fields: CourtGuideFields,
    *,
    store: CourtGuideStore | None = None,
) -> CourtGuide:
    """Save the user's version of a shipped court or one of their own courts."""
    store = store or get_court_guide_store()
    defaults = default_court_guides()
    is_default = any(court.id == court_id for court in defaults.courts)
    known = is_default or is_custom_court_id(court_id)
    existing = store.get(user_id, court_id) if known else None
    if not is_default and existing is None:
        raise CourtGuideNotFoundError(court_id)
    now = _now()
    stored = StoredCourtGuide(
        court_id=court_id,
        fields=fields,
        created_at=existing.created_at if existing else now,
        updated_at=now,
    )
    store.put(user_id, stored)
    logger.info("[court-guides] saved %s for user %s", court_id, user_id)
    if is_default:
        return _apply(defaults.get(court_id), stored, "customized")
    return _apply(defaults.get(defaults.default), stored, "custom")


def create_custom_court(
    user_id: str, fields: CourtGuideFields, *, store: CourtGuideStore | None = None
) -> CourtGuide:
    """Add a court of the user's own. Raises ``CustomCourtLimitError`` past the cap."""
    store = store or get_court_guide_store()
    defaults = default_court_guides()
    custom = [item for item in store.list_guides(user_id) if is_custom_court_id(item.court_id)]
    if len(custom) >= MAX_CUSTOM_COURTS:
        raise CustomCourtLimitError(user_id)
    now = _now()
    stored = StoredCourtGuide(
        court_id=f"custom_{secrets.token_hex(6)}",
        fields=fields,
        created_at=now,
        updated_at=now,
    )
    store.put(user_id, stored)
    logger.info("[court-guides] added %s for user %s", stored.court_id, user_id)
    return _apply(defaults.get(defaults.default), stored, "custom")


def reset_court_guide(user_id: str, court_id: str, *, store: CourtGuideStore | None = None) -> None:
    """Drop the user's version of a shipped court (idempotent), or delete their own court."""
    store = store or get_court_guide_store()
    is_default = any(court.id == court_id for court in default_court_guides().courts)
    if not is_default and not is_custom_court_id(court_id):
        raise CourtGuideNotFoundError(court_id)
    removed = store.delete(user_id, court_id)
    if not is_default and not removed:
        raise CourtGuideNotFoundError(court_id)
    logger.info("[court-guides] reset %s for user %s", court_id, user_id)


__all__ = [
    "COURT_GUIDE_KIND",
    "MAX_CUSTOM_COURTS",
    "CosmosCourtGuideStore",
    "CourtGuideFields",
    "CourtGuideNotFoundError",
    "CourtGuideStore",
    "CustomCourtLimitError",
    "LocalCourtGuideStore",
    "StoredCourtGuide",
    "create_custom_court",
    "default_fields",
    "effective_court_guide",
    "effective_court_guides",
    "get_court_guide_store",
    "is_custom_court_id",
    "reset_court_guide",
    "save_court_guide",
    "set_court_guide_store",
]
