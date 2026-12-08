import base64
import json

import pytest

from services.cloud_state import (
    DEFAULT_USER,
    ArtifactSmokeUploadRequest,
    BlobArtifactStore,
    BlobConfig,
    CosmosConfig,
    CosmosUserStateStore,
    LocalBlobArtifactStore,
    LocalCosmosUserStateStore,
    UserStateUpdate,
    _artifact_metadata,
    _resolve_blob_backend,
    _resolve_cosmos_backend,
    normalize_user,
    validate_production_cloud_configuration,
)


def test_auto_backend_selection_is_independent(monkeypatch) -> None:
    monkeypatch.delenv("CLOUD_STATE_BACKEND", raising=False)
    monkeypatch.delenv("COSMOS_STATE_BACKEND", raising=False)
    monkeypatch.delenv("BLOB_ARTIFACT_BACKEND", raising=False)
    monkeypatch.setenv("AZURE_COSMOS_ENDPOINT", "https://example.documents.azure.com")
    monkeypatch.setenv("AZURE_COSMOS_KEY", "cosmos-key")
    monkeypatch.delenv("AZURE_STORAGE_CONNECTION_STRING", raising=False)
    monkeypatch.delenv("AZURE_STORAGE_ACCOUNT_URL", raising=False)
    monkeypatch.delenv("AZURE_STORAGE_ACCOUNT_KEY", raising=False)
    monkeypatch.delenv("AZURE_STORAGE_SAS_TOKEN", raising=False)

    assert _resolve_cosmos_backend() == "azure"
    assert _resolve_blob_backend() == "local"


def test_explicit_blob_disabled_never_falls_back_local(monkeypatch) -> None:
    monkeypatch.setenv("BLOB_ARTIFACT_BACKEND", "disabled")

    assert _resolve_blob_backend() == "disabled"


def test_invalid_backend_selector_is_rejected(monkeypatch) -> None:
    monkeypatch.setenv("COSMOS_STATE_BACKEND", "sometimes")

    with pytest.raises(ValueError, match="COSMOS_STATE_BACKEND"):
        _resolve_cosmos_backend()


def test_unconfigured_cosmos_returns_default_smoke_user() -> None:
    store = CosmosUserStateStore(
        CosmosConfig(endpoint="", key="", database="bench", container="users")
    )

    user = store.get_user("smoke-user")

    assert user.id == "smoke-user"
    assert user.email == DEFAULT_USER.email
    assert store.status().status == "unconfigured"


def test_user_aliases_match_frontend_contract() -> None:
    user = normalize_user(
        DEFAULT_USER.model_copy(update={"display_name": "Ada Lovelace", "plan": "bench-team"})
    )

    dumped = user.model_dump(by_alias=True)

    assert dumped["displayName"] == "Ada Lovelace"
    assert dumped["initials"] == "AL"
    assert dumped["planLabel"] == "Bench Team"
    assert dumped["roleLabel"] == "Alpha Tester"
    assert dumped["joinedAt"] == "2024-09-12"


def test_local_store_normalizes_a_legacy_role_when_reading_existing_user(tmp_path) -> None:
    path = tmp_path / "cosmos" / "bench" / "user-state" / "user-legacy.json"
    path.parent.mkdir(parents=True)
    legacy_user = DEFAULT_USER.model_dump(mode="json", by_alias=True)
    legacy_user["roleLabel"] = "Legacy role"
    path.write_text(json.dumps({"user": legacy_user}), encoding="utf-8")

    user = LocalCosmosUserStateStore(tmp_path).get_user("user-legacy")

    assert user.role_label == "Alpha Tester"


@pytest.mark.parametrize("field", ["email", "plan"])
def test_user_update_rejects_authoritative_fields(field) -> None:
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        UserStateUpdate.model_validate({field: "attacker-controlled"})


def test_production_cloud_requires_explicit_azure_cosmos(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("COSMOS_STATE_BACKEND", "local")

    with pytest.raises(RuntimeError, match="COSMOS_STATE_BACKEND=azure"):
        validate_production_cloud_configuration()


def test_production_cloud_allows_azure_cosmos_and_disabled_blob(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("COSMOS_STATE_BACKEND", "azure")
    monkeypatch.setenv("BLOB_ARTIFACT_BACKEND", "disabled")
    monkeypatch.setenv("AZURE_COSMOS_ENDPOINT", "https://example.documents.azure.com")
    monkeypatch.setenv("AZURE_COSMOS_KEY", "secret")

    validate_production_cloud_configuration()


def test_unconfigured_blob_upload_fails_explicitly() -> None:
    store = BlobArtifactStore(
        BlobConfig(connection_string="", account_url="", credential="", container="artifacts")
    )
    request = ArtifactSmokeUploadRequest(
        filename="brief.txt",
        content_type="text/plain",
        content_base64=base64.b64encode(b"hello").decode("ascii"),
    )

    with pytest.raises(Exception, match="Azure Blob Storage is not configured"):
        store.upload_smoke_artifact(request)

    assert store.status().status == "unconfigured"


def test_local_cosmos_persists_user_state(tmp_path) -> None:
    store = LocalCosmosUserStateStore(tmp_path)

    user = store.apply_update(
        "smoke-user",
        UserStateUpdate.model_validate({"displayName": "Local Counsel"}),
    )
    reloaded = LocalCosmosUserStateStore(tmp_path).get_user("smoke-user")

    assert user.display_name == "Local Counsel"
    assert reloaded.display_name == "Local Counsel"
    assert store.status().status == "local_mock"


def test_local_blob_writes_artifact_and_metadata(tmp_path) -> None:
    store = LocalBlobArtifactStore(tmp_path)
    response = store.upload_smoke_artifact(
        ArtifactSmokeUploadRequest(
            filename="brief.txt",
            content_type="text/plain",
            content_base64=base64.b64encode(b"hello").decode("ascii"),
        )
    )

    stored = tmp_path / "blob" / "bench-artifacts" / response.blob_name

    assert stored.read_bytes() == b"hello"
    assert stored.with_suffix(".txt.metadata.json").exists()
    assert response.cloud.blob.status == "local_mock"


def test_artifact_request_bounds_metadata() -> None:
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        ArtifactSmokeUploadRequest(
            filename="brief.txt",
            content_base64=base64.b64encode(b"hello").decode("ascii"),
            metadata={f"key-{index}": "value" for index in range(17)},
        )


def test_artifact_metadata_cannot_override_server_provenance() -> None:
    request = ArtifactSmokeUploadRequest(
        filename="brief.txt",
        content_base64=base64.b64encode(b"hello").decode("ascii"),
        user_id="real-user",
        metadata={"user_id": "spoofed-user", "artifact_id": "spoofed-artifact"},
    )

    assert _artifact_metadata(request, "real-artifact") == {
        "user_id": "real-user",
        "artifact_id": "real-artifact",
    }
