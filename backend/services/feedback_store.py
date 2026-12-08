"""Durable storage for user-submitted product feedback.

Feedback documents are a new ``kind`` in the existing ``user-state`` Cosmos
container, mirroring ``usage_quota.py``: documents there already carry a
``kind`` discriminator and partition on ``/userId``, so feedback lands in the
same logical partition as the user's own state with no new container, env var,
or infrastructure change. The local mock writes JSON files under
``.local_cloud/feedback/`` instead.

Storage is the entire point of the feedback request, so failures propagate to
the caller; the router decides how to degrade. Logged details are identifiers
and sizes only — never the message content.
"""

from __future__ import annotations

import json
import os
import threading
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

from azure.cosmos import CosmosClient, PartitionKey

from services.cloud_state import CosmosConfig

FEEDBACK_KIND = "feedback"


@dataclass
class FeedbackRecord:
    user_id: str
    email: str
    category: str
    message: str
    route: str | None = None
    workspace_mode: str | None = None
    user_agent: str = ""
    id: str = field(default_factory=lambda: f"feedback_{uuid4().hex}")
    created_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())


class CosmosFeedbackStore:
    def __init__(self, config: CosmosConfig | None = None) -> None:
        self.config = config or CosmosConfig.from_env()
        self._container: Any | None = None

    def save(self, record: FeedbackRecord) -> FeedbackRecord:
        document = {
            "id": record.id,
            "userId": record.user_id,
            "kind": FEEDBACK_KIND,
            "email": record.email,
            "category": record.category,
            "message": record.message,
            "route": record.route,
            "workspaceMode": record.workspace_mode,
            "userAgent": record.user_agent,
            "createdAt": record.created_at,
        }
        self._get_container().create_item(document)
        return record

    def _get_container(self) -> Any:
        if not self.config.is_configured():
            raise RuntimeError(
                "Cosmos DB is not configured; set AZURE_COSMOS_ENDPOINT, "
                "AZURE_COSMOS_KEY, AZURE_COSMOS_DATABASE, AZURE_COSMOS_USER_CONTAINER"
            )
        if self._container is None:
            client = CosmosClient(self.config.endpoint, credential=self.config.key)
            database: Any = client.create_database_if_not_exists(self.config.database)
            self._container = database.create_container_if_not_exists(
                id=self.config.container,
                partition_key=PartitionKey(path="/userId"),
            )
        return self._container


class LocalFeedbackStore:
    def __init__(self, root: Path | None = None) -> None:
        self.root = root or _local_cloud_root()

    def save(self, record: FeedbackRecord) -> FeedbackRecord:
        document = {
            "id": record.id,
            "userId": record.user_id,
            "kind": FEEDBACK_KIND,
            "email": record.email,
            "category": record.category,
            "message": record.message,
            "route": record.route,
            "workspaceMode": record.workspace_mode,
            "userAgent": record.user_agent,
            "createdAt": record.created_at,
            "backend": "local_mock",
        }
        directory = self.root / "feedback" / _safe_user_part(record.user_id)
        directory.mkdir(parents=True, exist_ok=True)
        path = directory / f"{record.id}.json"
        path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")
        return record


def _safe_user_part(value: str) -> str:
    return "".join(char if char.isalnum() or char in "-_" else "_" for char in value) or "unknown"


def _local_cloud_root() -> Path:
    return Path(
        os.getenv(
            "LOCAL_CLOUD_STATE_DIR",
            str(Path(__file__).resolve().parent.parent / ".local_cloud"),
        )
    )


_STORE_LOCK = threading.Lock()
_STORE: CosmosFeedbackStore | LocalFeedbackStore | None = None


def get_feedback_store() -> CosmosFeedbackStore | LocalFeedbackStore:
    """Select the feedback store, mirroring how cloud_state picks its backend."""
    global _STORE
    with _STORE_LOCK:
        if _STORE is None:
            if _resolve_backend() == "azure":
                _STORE = CosmosFeedbackStore()
            else:
                _STORE = LocalFeedbackStore()
        return _STORE


def reset_feedback_store() -> None:
    """Drop the cached store so tests can reselect a backend."""
    global _STORE
    with _STORE_LOCK:
        _STORE = None


def _resolve_backend() -> str:
    value = os.getenv("COSMOS_STATE_BACKEND", "").strip().lower()
    aliases = {"mock": "local", "local_mock": "local", "cloud": "azure"}
    value = aliases.get(value, value)
    if value in {"auto", ""}:
        value = "azure" if CosmosConfig.from_env().is_configured() else "local"
    return value if value in {"local", "azure"} else "local"


def save_feedback(record: FeedbackRecord) -> FeedbackRecord:
    return get_feedback_store().save(record)
