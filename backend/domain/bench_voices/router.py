"""HTTP route for the bench voices counsel can choose at setup.

The list comes from ``config/bench_voices.toml`` and is empty unless the server
holds an ElevenLabs key, so the setup form shows the choice only when it would
work. The provider's own voice ids stay on the server: the form sends back the
catalog id, and the hearing socket resolves it.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from domain.auth.dependency import AuthenticatedUser, get_approved_user
from services.bench_voice import available_voices

router = APIRouter(prefix="/api/bench-voices", tags=["bench-voices"])


class BenchVoiceEntry(BaseModel):
    id: str = Field(description="Sent back as `bench_voice` on the hearing's config frame.")
    name: str
    description: str


class BenchVoicesResponse(BaseModel):
    provider: str = Field(description="Who reads these voices aloud. 'elevenlabs' today.")
    voices: list[BenchVoiceEntry] = Field(
        description="Empty when no optional voice is configured: the standard voice only."
    )


@router.get("")
def get_bench_voices(
    _user: AuthenticatedUser = Depends(get_approved_user),  # noqa: B008
) -> BenchVoicesResponse:
    return BenchVoicesResponse(
        provider="elevenlabs",
        voices=[
            BenchVoiceEntry(id=voice.id, name=voice.name, description=voice.description)
            for voice in available_voices()
        ],
    )
