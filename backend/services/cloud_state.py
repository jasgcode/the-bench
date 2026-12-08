from __future__ import annotations

import base64
import binascii
import json
import os
import re
from collections.abc import Callable
from contextlib import suppress
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

from azure.core.exceptions import ResourceExistsError, ResourceNotFoundError
from azure.cosmos import CosmosClient, PartitionKey
from azure.storage.blob import BlobServiceClient, ContentSettings
from pydantic import BaseModel, ConfigDict, Field, field_validator

Plan = str
ALPHA_TESTER_ROLE = "Alpha Tester"

# A seed factory produces the profile to persist when a user record is first
# provisioned (a cache miss). It is invoked lazily — only on first touch — so the
# authoritative profile lookup (e.g. WorkOS) stays off the read hot path.
SeedFactory = Callable[[str], "CurrentUser"]


class CurrentUser(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    email: str
    display_name: str = Field(alias="displayName")
    initials: str
    plan: Plan
    plan_label: str = Field(alias="planLabel")
    role_label: str = Field(default=ALPHA_TESTER_ROLE, alias="roleLabel")
    joined_at: str = Field(alias="joinedAt")
    # WorkOS AuthKit's waitlist gates *signup*: an unapproved entry is not a user
    # and never obtains a session, so a request carrying a valid JWT has already
    # been admitted. This flag is therefore a per-user suspension switch, not an
    # onboarding queue — set it False in the store to lock someone out.
    approved: bool = True


class CloudServiceStatus(BaseModel):
    status: str
    detail: str


class CloudStateStatus(BaseModel):
    cosmos: CloudServiceStatus
    blob: CloudServiceStatus


class UserStateResponse(BaseModel):
    user: CurrentUser
    cloud: CloudStateStatus


class UserStateUpdate(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    display_name: str | None = Field(default=None, alias="displayName", min_length=1)
    approved: bool | None = None


class ArtifactSmokeUploadRequest(BaseModel):
    filename: str = Field(min_length=1)
    content_type: str = "application/octet-stream"
    content_base64: str = Field(min_length=1, max_length=10_485_760)
    user_id: str = "smoke-user"
    metadata: dict[str, str] = Field(default_factory=dict, max_length=16)

    @field_validator("metadata")
    @classmethod
    def _validate_metadata(cls, value: dict[str, str]) -> dict[str, str]:
        for key, item in value.items():
            if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,63}", key):
                raise ValueError("metadata keys must be 1-64 ASCII letters, digits, or underscores")
            if len(item) > 256 or not item.isascii():
                raise ValueError("metadata values must be at most 256 ASCII characters")
        return value


class ArtifactSmokeUploadResponse(BaseModel):
    artifact_id: str
    user_id: str
    filename: str
    content_type: str
    blob_name: str
    container: str
    size_bytes: int
    cloud: CloudStateStatus


PLAN_LABELS: dict[str, str] = {
    "bench-free": "Bench Free",
    "bench-pro": "Bench Pro",
    "bench-team": "Bench Team",
}


DEFAULT_USER = CurrentUser(
    id="smoke-user",
    email="counsel@example.test",
    displayName="Counsel",
    initials="CL",
    plan="bench-pro",
    planLabel=PLAN_LABELS["bench-pro"],
    joinedAt="2024-09-12",
)


def _now() -> str:
    return datetime.now(UTC).isoformat()


def compute_initials(name: str) -> str:
    parts = [p for p in name.strip().split() if p]
    first = parts[0] if parts else ""
    if not first:
        return ""
    if len(parts) == 1:
        return first[:2].upper()
    return f"{first[0]}{parts[-1][0]}".upper()


def _provision_seed(user_id: str, seed_factory: SeedFactory | None) -> CurrentUser:
    """The profile to persist on first touch: the authoritative one from the seed
    factory if given, else the placeholder default. The factory is expected not to
    raise (adapters degrade to a default internally)."""
    base = seed_factory(user_id) if seed_factory is not None else DEFAULT_USER
    return base.model_copy(update={"id": user_id})


def _service_status(
    configured: bool,
    configured_detail: str,
    missing_detail: str,
) -> CloudServiceStatus:
    return CloudServiceStatus(
        status="configured" if configured else "unconfigured",
        detail=configured_detail if configured else missing_detail,
    )


def _local_cloud_root() -> Path:
    return Path(
        os.getenv(
            "LOCAL_CLOUD_STATE_DIR",
            str(Path(__file__).resolve().parent.parent / ".local_cloud"),
        )
    )


@dataclass(frozen=True)
class CosmosConfig:
    endpoint: str
    key: str
    database: str
    container: str

    @classmethod
    def from_env(cls) -> CosmosConfig:
        return cls(
            endpoint=os.getenv("AZURE_COSMOS_ENDPOINT", os.getenv("COSMOS_ENDPOINT", "")),
            key=os.getenv("AZURE_COSMOS_KEY", os.getenv("COSMOS_KEY", "")),
            database=os.getenv("AZURE_COSMOS_DATABASE", os.getenv("COSMOS_DATABASE", "bench")),
            container=os.getenv(
                "AZURE_COSMOS_USER_CONTAINER",
                os.getenv("COSMOS_USER_CONTAINER", "user-state"),
            ),
        )

    def is_configured(self) -> bool:
        return bool(self.endpoint and self.key and self.database and self.container)


@dataclass(frozen=True)
class BlobConfig:
    connection_string: str
    account_url: str
    credential: str
    container: str

    @classmethod
    def from_env(cls) -> BlobConfig:
        return cls(
            connection_string=os.getenv("AZURE_STORAGE_CONNECTION_STRING", ""),
            account_url=os.getenv("AZURE_STORAGE_ACCOUNT_URL", ""),
            credential=(
                os.getenv("AZURE_STORAGE_SAS_TOKEN", "")
                or os.getenv("AZURE_STORAGE_ACCOUNT_KEY", "")
            ),
            container=os.getenv(
                "AZURE_STORAGE_ARTIFACT_CONTAINER",
                os.getenv("AZURE_STORAGE_CONTAINER", "bench-artifacts"),
            ),
        )

    def is_configured(self) -> bool:
        has_connection = bool(self.connection_string)
        has_account_auth = bool(self.account_url and self.credential)
        return bool(self.container and (has_connection or has_account_auth))


def _backend_selector(name: str) -> str:
    value = os.getenv(name, "").strip().lower()
    if value:
        return value
    legacy = os.getenv("CLOUD_STATE_BACKEND", "").strip().lower()
    return legacy or "auto"


def _resolve_cosmos_backend() -> str:
    backend = _backend_selector("COSMOS_STATE_BACKEND")
    aliases = {"mock": "local", "local_mock": "local", "cloud": "azure"}
    backend = aliases.get(backend, backend)
    if backend not in {"auto", "local", "azure"}:
        raise ValueError("COSMOS_STATE_BACKEND must be one of: auto, local, azure")
    if backend == "auto":
        return "azure" if CosmosConfig.from_env().is_configured() else "local"
    return backend


def _resolve_blob_backend() -> str:
    backend = _backend_selector("BLOB_ARTIFACT_BACKEND")
    aliases = {"mock": "local", "local_mock": "local", "cloud": "azure"}
    backend = aliases.get(backend, backend)
    if backend not in {"auto", "local", "azure", "disabled"}:
        raise ValueError("BLOB_ARTIFACT_BACKEND must be one of: auto, local, azure, disabled")
    if backend == "auto":
        return "azure" if BlobConfig.from_env().is_configured() else "local"
    return backend


def validate_production_cloud_configuration() -> None:
    if os.getenv("APP_ENV", "").strip().lower() != "production":
        return
    if _resolve_cosmos_backend() != "azure":
        raise RuntimeError("Production requires COSMOS_STATE_BACKEND=azure")
    if not CosmosConfig.from_env().is_configured():
        raise RuntimeError(
            "Production Cosmos requires AZURE_COSMOS_ENDPOINT, AZURE_COSMOS_KEY, "
            "AZURE_COSMOS_DATABASE, and AZURE_COSMOS_USER_CONTAINER"
        )
    blob_backend = _resolve_blob_backend()
    if blob_backend not in {"azure", "disabled"}:
        raise RuntimeError("Production requires BLOB_ARTIFACT_BACKEND=azure or disabled")
    if blob_backend == "azure" and not BlobConfig.from_env().is_configured():
        raise RuntimeError("BLOB_ARTIFACT_BACKEND=azure requires complete Azure Storage config")


def _use_local_cloud() -> bool:
    """Compatibility helper for older callers; Cosmos selection is authoritative."""
    return _resolve_cosmos_backend() == "local"


class CloudStateNotConfiguredError(RuntimeError):
    pass


class CosmosUserStateStore:
    def __init__(self, config: CosmosConfig | None = None) -> None:
        self.config = config or CosmosConfig.from_env()
        self._container: Any | None = None

    def status(self) -> CloudServiceStatus:
        return _service_status(
            self.config.is_configured(),
            f"Cosmos DB {self.config.database}/{self.config.container}",
            (
                "Set AZURE_COSMOS_ENDPOINT, AZURE_COSMOS_KEY, "
                "AZURE_COSMOS_DATABASE, and AZURE_COSMOS_USER_CONTAINER."
            ),
        )

    def get_user(
        self, user_id: str = DEFAULT_USER.id, seed_factory: SeedFactory | None = None
    ) -> CurrentUser:
        if not self.config.is_configured():
            return _provision_seed(user_id, seed_factory)
        container = self._get_container()
        try:
            raw = container.read_item(item=user_id, partition_key=user_id)
        except ResourceNotFoundError:
            user = _provision_seed(user_id, seed_factory)
            self.save_user(user)
            return user
        return normalize_user(CurrentUser.model_validate(raw["user"]))

    def save_user(self, user: CurrentUser) -> CurrentUser:
        user = normalize_user(user)
        if not self.config.is_configured():
            return user
        document = {
            "id": user.id,
            "userId": user.id,
            "kind": "user-state",
            "user": user.model_dump(mode="json", by_alias=True),
            "updatedAt": _now(),
        }
        self._get_container().upsert_item(document)
        return user

    def apply_update(
        self,
        user_id: str,
        update: UserStateUpdate,
        seed_factory: SeedFactory | None = None,
    ) -> CurrentUser:
        current = self.get_user(user_id, seed_factory=seed_factory)
        patch = update.model_dump(exclude_unset=True, by_alias=False)
        user = current.model_copy(update=patch)
        return self.save_user(user)

    def _get_container(self) -> Any:
        if not self.config.is_configured():
            raise CloudStateNotConfiguredError("Cosmos DB is not configured")
        if self._container is None:
            client = CosmosClient(self.config.endpoint, credential=self.config.key)
            database: Any = client.create_database_if_not_exists(self.config.database)
            self._container = database.create_container_if_not_exists(
                id=self.config.container,
                partition_key=PartitionKey(path="/userId"),
            )
        return self._container


class BlobArtifactStore:
    def __init__(self, config: BlobConfig | None = None) -> None:
        self.config = config or BlobConfig.from_env()
        self._container_client: Any | None = None

    def status(self) -> CloudServiceStatus:
        return _service_status(
            self.config.is_configured(),
            f"Blob container {self.config.container}",
            (
                "Set AZURE_STORAGE_CONNECTION_STRING or AZURE_STORAGE_ACCOUNT_URL plus "
                "AZURE_STORAGE_SAS_TOKEN/ACCOUNT_KEY."
            ),
        )

    def upload_smoke_artifact(
        self,
        request: ArtifactSmokeUploadRequest,
    ) -> ArtifactSmokeUploadResponse:
        if not self.config.is_configured():
            raise CloudStateNotConfiguredError("Azure Blob Storage is not configured")
        try:
            content = base64.b64decode(request.content_base64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("content_base64 must be valid base64") from exc
        artifact_id = f"art_{uuid4().hex}"
        filename = _safe_filename(request.filename)
        blob_name = f"users/{_safe_path_part(request.user_id)}/artifacts/{artifact_id}/{filename}"
        metadata = _artifact_metadata(request, artifact_id)
        blob_client = self._get_container_client().get_blob_client(blob_name)
        blob_client.upload_blob(
            content,
            overwrite=False,
            content_settings=ContentSettings(content_type=request.content_type),
            metadata={k: v for k, v in metadata.items() if k and v},
        )
        return ArtifactSmokeUploadResponse(
            artifact_id=artifact_id,
            user_id=request.user_id,
            filename=request.filename,
            content_type=request.content_type,
            blob_name=blob_name,
            container=self.config.container,
            size_bytes=len(content),
            cloud=cloud_state_status(),
        )

    def _get_container_client(self) -> Any:
        if not self.config.is_configured():
            raise CloudStateNotConfiguredError("Azure Blob Storage is not configured")
        if self._container_client is None:
            if self.config.connection_string:
                service = BlobServiceClient.from_connection_string(self.config.connection_string)
            else:
                service = BlobServiceClient(
                    account_url=self.config.account_url,
                    credential=self.config.credential,
                )
            self._container_client = service.get_container_client(self.config.container)
            with suppress(ResourceExistsError):
                self._container_client.create_container()
        return self._container_client


class LocalCosmosUserStateStore:
    def __init__(self, root: Path | None = None) -> None:
        self.root = root or _local_cloud_root()

    def status(self) -> CloudServiceStatus:
        return CloudServiceStatus(
            status="local_mock",
            detail=f"Local Cosmos mock at {self._container_dir()}",
        )

    def get_user(
        self, user_id: str = DEFAULT_USER.id, seed_factory: SeedFactory | None = None
    ) -> CurrentUser:
        path = self._document_path(user_id)
        if not path.exists():
            user = _provision_seed(user_id, seed_factory)
            self.save_user(user)
            return user
        raw = json.loads(path.read_text(encoding="utf-8"))
        return normalize_user(CurrentUser.model_validate(raw["user"]))

    def save_user(self, user: CurrentUser) -> CurrentUser:
        user = normalize_user(user)
        document = {
            "id": user.id,
            "userId": user.id,
            "kind": "user-state",
            "user": user.model_dump(mode="json", by_alias=True),
            "updatedAt": _now(),
            "backend": "local_mock",
        }
        path = self._document_path(user.id)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")
        return user

    def apply_update(
        self,
        user_id: str,
        update: UserStateUpdate,
        seed_factory: SeedFactory | None = None,
    ) -> CurrentUser:
        current = self.get_user(user_id, seed_factory=seed_factory)
        patch = update.model_dump(exclude_unset=True, by_alias=False)
        return self.save_user(current.model_copy(update=patch))

    def _container_dir(self) -> Path:
        config = CosmosConfig.from_env()
        return self.root / "cosmos" / config.database / config.container

    def _document_path(self, user_id: str) -> Path:
        return self._container_dir() / f"{_safe_path_part(user_id)}.json"


class LocalBlobArtifactStore:
    def __init__(self, root: Path | None = None) -> None:
        self.root = root or _local_cloud_root()
        self.config = BlobConfig.from_env()

    def status(self) -> CloudServiceStatus:
        return CloudServiceStatus(
            status="local_mock",
            detail=f"Local Blob mock at {self._container_dir()}",
        )

    def upload_smoke_artifact(
        self,
        request: ArtifactSmokeUploadRequest,
    ) -> ArtifactSmokeUploadResponse:
        try:
            content = base64.b64decode(request.content_base64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("content_base64 must be valid base64") from exc
        artifact_id = f"art_{uuid4().hex}"
        filename = _safe_filename(request.filename)
        blob_name = f"users/{_safe_path_part(request.user_id)}/artifacts/{artifact_id}/{filename}"
        destination = self._container_dir() / blob_name
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(content)
        metadata_path = destination.with_suffix(destination.suffix + ".metadata.json")
        metadata_path.write_text(
            json.dumps(
                {
                    "artifact_id": artifact_id,
                    "user_id": request.user_id,
                    "filename": request.filename,
                    "content_type": request.content_type,
                    "metadata": _artifact_metadata(request, artifact_id),
                    "createdAt": _now(),
                    "backend": "local_mock",
                },
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )
        return ArtifactSmokeUploadResponse(
            artifact_id=artifact_id,
            user_id=request.user_id,
            filename=request.filename,
            content_type=request.content_type,
            blob_name=blob_name,
            container=self.config.container,
            size_bytes=len(content),
            cloud=cloud_state_status(),
        )

    def _container_dir(self) -> Path:
        return self.root / "blob" / self.config.container


class DisabledBlobArtifactStore:
    def status(self) -> CloudServiceStatus:
        return CloudServiceStatus(
            status="unconfigured",
            detail="Blob artifact storage is disabled",
        )

    def upload_smoke_artifact(
        self, request: ArtifactSmokeUploadRequest
    ) -> ArtifactSmokeUploadResponse:
        del request
        raise CloudStateNotConfiguredError("Blob artifact storage is disabled")


def normalize_user(user: CurrentUser) -> CurrentUser:
    plan = user.plan if user.plan in PLAN_LABELS else "bench-free"
    return user.model_copy(
        update={
            "initials": compute_initials(user.display_name),
            "plan": plan,
            "plan_label": PLAN_LABELS[plan],
            "role_label": ALPHA_TESTER_ROLE,
        }
    )


def cloud_state_status() -> CloudStateStatus:
    return CloudStateStatus(
        cosmos=cosmos_user_state_store.status(),
        blob=blob_artifact_store.status(),
    )


def get_user_state(
    user_id: str = DEFAULT_USER.id, seed: SeedFactory | None = None
) -> UserStateResponse:
    return UserStateResponse(
        user=cosmos_user_state_store.get_user(user_id, seed_factory=seed),
        cloud=cloud_state_status(),
    )


def update_user_state(
    user_id: str,
    update: UserStateUpdate,
    seed: SeedFactory | None = None,
) -> UserStateResponse:
    user = cosmos_user_state_store.apply_update(user_id, update, seed_factory=seed)
    return UserStateResponse(user=user, cloud=cloud_state_status())


def upload_smoke_artifact(request: ArtifactSmokeUploadRequest) -> ArtifactSmokeUploadResponse:
    return blob_artifact_store.upload_smoke_artifact(request)


def _safe_filename(filename: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", filename.strip()).strip(".-")
    return cleaned or "artifact.bin"


def _safe_path_part(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]+", "-", value.strip()).strip("-")
    return cleaned or "unknown"


def _artifact_metadata(request: ArtifactSmokeUploadRequest, artifact_id: str) -> dict[str, str]:
    metadata = {
        key: value
        for key, value in request.metadata.items()
        if key not in {"user_id", "artifact_id"}
    }
    metadata.update({"user_id": request.user_id, "artifact_id": artifact_id})
    return metadata


if _resolve_cosmos_backend() == "local":
    cosmos_user_state_store = LocalCosmosUserStateStore()
else:
    cosmos_user_state_store = CosmosUserStateStore()

_blob_backend = _resolve_blob_backend()
if _blob_backend == "local":
    blob_artifact_store = LocalBlobArtifactStore()
elif _blob_backend == "disabled":
    blob_artifact_store = DisabledBlobArtifactStore()
else:
    blob_artifact_store = BlobArtifactStore()
