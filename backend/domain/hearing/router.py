from __future__ import annotations

import logging

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from domain.auth.dependency import AuthenticatedUser, get_approved_user, get_current_user
from engine import get_engine
from services.azure_ai_config import (
    azure_document_intelligence_from_env,
    azure_speech_from_env,
)
from services.media_config import load_stt_config, load_tts_config
from services.rate_limits import enforce_rate_limit
from services.scribe_transcription import (
    ScribeTokenError,
    mint_scribe_token,
    scribe_available,
    scribe_model,
)

router = APIRouter(prefix="/api/hearing", tags=["hearing"])
logger = logging.getLogger("the-bench.hearing")


class HearingServiceStatus(BaseModel):
    service: str
    provider: str
    configured: bool
    detail: str
    # Reserved for a reachability probe; the open backend leaves them unset.
    reachable: bool | None = None
    latency_ms: int | None = None


class HearingAzureServicesResponse(BaseModel):
    document_intelligence: HearingServiceStatus
    llm: HearingServiceStatus
    stt: HearingServiceStatus
    tts: HearingServiceStatus


class SpeechTokenResponse(BaseModel):
    token: str
    region: str
    language: str
    expires_in_seconds: int


class TranscriptionOptionsResponse(BaseModel):
    elevenlabs: bool = Field(
        description="Whether counsel may choose ElevenLabs Scribe to transcribe their speech."
    )
    elevenlabs_model: str = Field(description="The ElevenLabs realtime model that would be used.")


class ScribeTokenResponse(BaseModel):
    token: str = Field(description="Single-use: opens one ElevenLabs realtime socket.")
    model_id: str
    expires_in_seconds: int


@router.get("/azure-services")
def azure_services_status(
    _user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> HearingAzureServicesResponse:
    doc_cfg = azure_document_intelligence_from_env()
    stt_cfg = load_stt_config()
    tts_cfg = load_tts_config()
    speech_cfg = azure_speech_from_env()
    engine = get_engine().status()

    return HearingAzureServicesResponse(
        document_intelligence=HearingServiceStatus(
            service="Azure Document Intelligence",
            provider="azure-document-intelligence",
            configured=bool(doc_cfg.endpoint and doc_cfg.api_key),
            detail=doc_cfg.endpoint or "Set AZURE_DOCUMENT_ENDPOINT and AZURE_DOCUMENT_API_KEY.",
        ),
        llm=HearingServiceStatus(
            service="Bench engine",
            provider=engine.name,
            configured=engine.ready,
            detail=engine.detail or engine.label,
        ),
        stt=HearingServiceStatus(
            service="Azure Speech STT",
            provider=stt_cfg.provider,
            configured=stt_cfg.provider == "azure"
            and bool(speech_cfg.api_key and speech_cfg.region),
            detail=(
                f"{speech_cfg.region} · {speech_cfg.stt_language}"
                if stt_cfg.provider == "azure" and speech_cfg.api_key
                else "Set AZURE_SPEECH_API_KEY and AZURE_SPEECH_REGION."
            ),
        ),
        tts=HearingServiceStatus(
            service="Azure Speech TTS",
            provider=tts_cfg.provider,
            configured=tts_cfg.provider == "azure"
            and bool(speech_cfg.api_key and speech_cfg.region),
            detail=(
                f"{speech_cfg.region} · {speech_cfg.tts_voice}"
                if tts_cfg.provider == "azure" and speech_cfg.api_key
                else "Set TTS_PROVIDER=azure and AZURE_SPEECH_API_KEY."
            ),
        ),
    )


@router.get("/speech-token")
async def speech_token(
    user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
) -> SpeechTokenResponse:
    enforce_rate_limit(user.id, "speech_tokens", default_requests=60)
    speech_cfg = azure_speech_from_env()
    if not speech_cfg.api_key or not speech_cfg.region:
        logger.warning("Azure Speech token requested while Speech is unconfigured")
        raise HTTPException(status_code=503, detail="Azure Speech is not configured")

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(
                speech_cfg.issue_token_regional_url,
                headers={"Ocp-Apim-Subscription-Key": speech_cfg.api_key},
            )
        response.raise_for_status()
    except httpx.HTTPError as exc:
        logger.warning("Azure Speech token request failed: %s", exc)
        raise HTTPException(status_code=502, detail="Azure Speech token request failed") from exc

    return SpeechTokenResponse(
        token=response.text,
        region=speech_cfg.region,
        language=speech_cfg.stt_language,
        expires_in_seconds=540,
    )


@router.get("/transcription-options")
def transcription_options(
    _user: AuthenticatedUser = Depends(get_approved_user),  # noqa: B008
) -> TranscriptionOptionsResponse:
    """What the setup form may offer besides the standard (Azure) transcriber."""
    return TranscriptionOptionsResponse(
        elevenlabs=scribe_available(), elevenlabs_model=scribe_model()
    )


@router.get("/scribe-token")
async def scribe_token(
    user: AuthenticatedUser = Depends(get_approved_user),  # noqa: B008
) -> ScribeTokenResponse:
    """A single-use token for the browser to stream counsel's speech to ElevenLabs."""
    enforce_rate_limit(user.id, "scribe_tokens", default_requests=60)
    if not scribe_available():
        raise HTTPException(status_code=503, detail="ElevenLabs transcription is not configured")
    try:
        minted = await mint_scribe_token()
    except ScribeTokenError as exc:
        logger.warning("ElevenLabs Scribe token request failed: %s", exc)
        raise HTTPException(
            status_code=502, detail="ElevenLabs transcription token request failed"
        ) from None
    return ScribeTokenResponse(
        token=minted.token,
        model_id=minted.model_id,
        expires_in_seconds=minted.expires_in_seconds,
    )
