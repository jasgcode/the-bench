"""Per-user session ('chat') persistence — the durable backing for sidebar history.

Mirrors the `cloud_state` real/Local-mock split: a `CosmosSessionStore` keyed by
the WorkOS `user.id` (Cosmos partition `/userId`, own `sessions` container) and a
`LocalCosmosSessionStore` filesystem mock, selected by the same `_use_local_cloud`
switch. One document per session; `list_sessions` is scoped to a single user, so a
client can only ever see its own history. Cosmos selection is independent from
optional Blob artifact storage.
"""

from __future__ import annotations

import json
import os
import threading
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from azure.core import MatchConditions
from azure.core.exceptions import ResourceExistsError, ResourceModifiedError, ResourceNotFoundError
from azure.cosmos import CosmosClient, PartitionKey
from pydantic import BaseModel, ConfigDict, Field, field_validator

from services.cloud_state import (
    CloudServiceStatus,
    CosmosConfig,
    _local_cloud_root,
    _resolve_cosmos_backend,
    _safe_path_part,
    _service_status,
)

VALID_MODES = {"hearing", "research", "judge-search", "socratic"}
MAX_SESSION_CONTENT_BYTES = 1024 * 1024
MAX_SESSION_CONTENT_DEPTH = 20


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _validate_session_content(value: dict[str, Any] | None) -> dict[str, Any] | None:
    if value is None:
        return None
    stack: list[tuple[Any, int]] = [(value, 1)]
    while stack:
        item, depth = stack.pop()
        if depth > MAX_SESSION_CONTENT_DEPTH:
            raise ValueError(f"session content nesting may not exceed {MAX_SESSION_CONTENT_DEPTH}")
        if isinstance(item, dict):
            stack.extend((child, depth + 1) for child in item.values())
        elif isinstance(item, list):
            stack.extend((child, depth + 1) for child in item)
    try:
        encoded = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    except (TypeError, ValueError) as exc:
        raise ValueError("session content must be JSON serializable") from exc
    if len(encoded) > MAX_SESSION_CONTENT_BYTES:
        raise ValueError("session content may not exceed 1 MiB")
    return value


class SessionRecord(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    mode: str
    title: str = Field(min_length=1, max_length=200)
    created_at: str = Field(alias="createdAt")
    pinned: bool = False
    started: bool = False
    query: str | None = Field(default=None, max_length=4_000)
    # Opaque, client-authoritative session payload (e.g. hearing transcript,
    # scores, agenda). The store never inspects its shape — the frontend owns it.
    content: dict[str, Any] | None = None

    _bound_content = field_validator("content")(_validate_session_content)

    @field_validator("mode")
    @classmethod
    def _validate_mode(cls, value: str) -> str:
        if value not in VALID_MODES:
            raise ValueError(f"mode must be one of {sorted(VALID_MODES)}")
        return value


class SessionCreate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    mode: str
    title: str = Field(min_length=1, max_length=200)
    query: str | None = Field(default=None, max_length=4_000)

    @field_validator("mode")
    @classmethod
    def _validate_mode(cls, value: str) -> str:
        if value not in VALID_MODES:
            raise ValueError(f"mode must be one of {sorted(VALID_MODES)}")
        return value


class SessionUpdate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    title: str | None = Field(default=None, min_length=1, max_length=200)
    pinned: bool | None = None
    started: bool | None = None
    query: str | None = Field(default=None, max_length=4_000)
    content: dict[str, Any] | None = None

    _bound_content = field_validator("content")(_validate_session_content)


class SessionNotFoundError(LookupError):
    pass


class SessionAlreadyExistsError(RuntimeError):
    pass


class SessionConflictError(RuntimeError):
    """The record changed under us on every attempt of a bounded ETag retry."""


# How many times a Cosmos update re-reads and re-applies when a concurrent
# writer wins the ETag check before we give up and report a conflict.
_MAX_UPDATE_ATTEMPTS = 5


@dataclass(frozen=True)
class SessionCosmosConfig:
    endpoint: str
    key: str
    database: str
    container: str

    @classmethod
    def from_env(cls) -> SessionCosmosConfig:
        base = CosmosConfig.from_env()
        return cls(
            endpoint=base.endpoint,
            key=base.key,
            database=base.database,
            container=os.getenv("AZURE_COSMOS_SESSION_CONTAINER", "sessions"),
        )

    def is_configured(self) -> bool:
        return bool(self.endpoint and self.key and self.database and self.container)


def _to_record(create: SessionCreate) -> SessionRecord:
    return SessionRecord(
        id=create.id,
        mode=create.mode,
        title=create.title,
        createdAt=_now(),
        pinned=False,
        started=False,
        query=create.query,
    )


def _apply_patch(record: SessionRecord, patch: SessionUpdate) -> SessionRecord:
    return record.model_copy(update=patch.model_dump(exclude_unset=True, by_alias=False))


class CosmosSessionStore:
    def __init__(self, config: SessionCosmosConfig | None = None) -> None:
        self.config = config or SessionCosmosConfig.from_env()
        self._container: Any | None = None

    def status(self) -> CloudServiceStatus:
        return _service_status(
            self.config.is_configured(),
            f"Cosmos DB {self.config.database}/{self.config.container}",
            "Set AZURE_COSMOS_* (shared) and optionally AZURE_COSMOS_SESSION_CONTAINER.",
        )

    def list_sessions(self, user_id: str) -> list[SessionRecord]:
        container = self._get_container()
        items = container.query_items(
            query="SELECT * FROM c WHERE c.userId = @uid ORDER BY c.session.createdAt DESC",
            parameters=[{"name": "@uid", "value": user_id}],
            partition_key=user_id,
        )
        return [SessionRecord.model_validate(item["session"]) for item in items]

    def get_session(self, user_id: str, session_id: str) -> SessionRecord:
        try:
            raw = self._get_container().read_item(item=session_id, partition_key=user_id)
        except ResourceNotFoundError as exc:
            raise SessionNotFoundError(session_id) from exc
        return SessionRecord.model_validate(raw["session"])

    def create_session(self, user_id: str, create: SessionCreate) -> SessionRecord:
        record = _to_record(create)
        try:
            self._get_container().create_item(_envelope(user_id, record))
        except ResourceExistsError as exc:
            raise SessionAlreadyExistsError(record.id) from exc
        return record

    def update_session(self, user_id: str, session_id: str, patch: SessionUpdate) -> SessionRecord:
        container = self._get_container()
        for _attempt in range(_MAX_UPDATE_ATTEMPTS):
            try:
                raw = container.read_item(item=session_id, partition_key=user_id)
            except ResourceNotFoundError as exc:
                raise SessionNotFoundError(session_id) from exc
            record = _apply_patch(SessionRecord.model_validate(raw["session"]), patch)
            try:
                # The ETag guard makes read-modify-write atomic: a concurrent
                # writer between our read and write raises instead of silently
                # reverting their patch, and we retry on the fresh record.
                container.upsert_item(
                    _envelope(user_id, record),
                    etag=raw.get("_etag"),
                    match_condition=MatchConditions.IfNotModified,
                )
            except ResourceModifiedError:
                continue
            return record
        raise SessionConflictError(session_id)

    def delete_session(self, user_id: str, session_id: str) -> None:
        try:
            self._get_container().delete_item(item=session_id, partition_key=user_id)
        except ResourceNotFoundError as exc:
            raise SessionNotFoundError(session_id) from exc

    def _get_container(self) -> Any:
        if self._container is None:
            client = CosmosClient(self.config.endpoint, credential=self.config.key)
            database: Any = client.create_database_if_not_exists(self.config.database)
            self._container = database.create_container_if_not_exists(
                id=self.config.container,
                partition_key=PartitionKey(path="/userId"),
            )
        return self._container


class LocalCosmosSessionStore:
    def __init__(self, root: Path | None = None) -> None:
        self.root = root or _local_cloud_root()
        # FastAPI runs sync routes in a threadpool, so every read-modify-write
        # on the JSON files must be serialized or one writer reverts another.
        self._lock = threading.Lock()

    def status(self) -> CloudServiceStatus:
        return CloudServiceStatus(
            status="local_mock",
            detail=f"Local Cosmos sessions mock at {self._sessions_root()}",
        )

    def list_sessions(self, user_id: str) -> list[SessionRecord]:
        with self._lock:
            user_dir = self._user_dir(user_id)
            if not user_dir.exists():
                return []
            records = [
                SessionRecord.model_validate(json.loads(p.read_text(encoding="utf-8"))["session"])
                for p in user_dir.glob("*.json")
            ]
        # Newest first — the sidebar expects reverse-chronological order.
        return sorted(records, key=lambda r: r.created_at, reverse=True)

    def get_session(self, user_id: str, session_id: str) -> SessionRecord:
        with self._lock:
            path = self._document_path(user_id, session_id)
            if not path.exists():
                raise SessionNotFoundError(session_id)
            raw = json.loads(path.read_text(encoding="utf-8"))
        return SessionRecord.model_validate(raw["session"])

    def create_session(self, user_id: str, create: SessionCreate) -> SessionRecord:
        with self._lock:
            record = _to_record(create)
            if self._document_path(user_id, record.id).exists():
                raise SessionAlreadyExistsError(record.id)
            self._write(user_id, record)
        return record

    def update_session(self, user_id: str, session_id: str, patch: SessionUpdate) -> SessionRecord:
        with self._lock:
            path = self._document_path(user_id, session_id)
            if not path.exists():
                raise SessionNotFoundError(session_id)
            raw = json.loads(path.read_text(encoding="utf-8"))
            record = _apply_patch(SessionRecord.model_validate(raw["session"]), patch)
            self._write(user_id, record)
        return record

    def delete_session(self, user_id: str, session_id: str) -> None:
        with self._lock:
            path = self._document_path(user_id, session_id)
            if not path.exists():
                raise SessionNotFoundError(session_id)
            path.unlink()

    def _write(self, user_id: str, record: SessionRecord) -> None:
        path = self._document_path(user_id, record.id)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(_envelope(user_id, record), indent=2) + "\n", encoding="utf-8")

    def _sessions_root(self) -> Path:
        config = SessionCosmosConfig.from_env()
        return self.root / "cosmos" / config.database / config.container

    def _user_dir(self, user_id: str) -> Path:
        return self._sessions_root() / _safe_path_part(user_id)

    def _document_path(self, user_id: str, session_id: str) -> Path:
        return self._user_dir(user_id) / f"{_safe_path_part(session_id)}.json"


def _envelope(user_id: str, record: SessionRecord) -> dict[str, Any]:
    return {
        "id": record.id,
        "userId": user_id,
        "kind": "session",
        "session": record.model_dump(mode="json", by_alias=True),
        "updatedAt": _now(),
    }


def _build_store() -> CosmosSessionStore | LocalCosmosSessionStore:
    if _resolve_cosmos_backend() == "local":
        return LocalCosmosSessionStore()
    return CosmosSessionStore()


session_store = _build_store()


def list_sessions(user_id: str) -> list[SessionRecord]:
    return session_store.list_sessions(user_id)


def get_session(user_id: str, session_id: str) -> SessionRecord:
    return session_store.get_session(user_id, session_id)


def create_session(user_id: str, create: SessionCreate) -> SessionRecord:
    return session_store.create_session(user_id, create)


def update_session(user_id: str, session_id: str, patch: SessionUpdate) -> SessionRecord:
    return session_store.update_session(user_id, session_id, patch)


def delete_session(user_id: str, session_id: str) -> None:
    session_store.delete_session(user_id, session_id)
