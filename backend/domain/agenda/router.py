"""The predicted agenda, streamed as server-sent events while the engine works.

``POST /api/projected-timeline/generate-stream`` sends the engine's progress
events (see ``engine.contract.AgendaEvent``), then ``done`` with the full
``PredictedTopicSets`` or ``error`` with a detail safe to show.
"""

from __future__ import annotations

import json
import logging
import math
from typing import Any

import anyio
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from domain.auth.dependency import AuthenticatedUser, get_approved_user
from engine import EngineError, get_engine
from engine.models import PredictedTopicSets, TopicPredictionRequest
from services.rate_limits import enforce_rate_limit
from services.usage_quota import enforce_usage_quota

logger = logging.getLogger("the-bench.agenda")

router = APIRouter(prefix="/api/projected-timeline", tags=["projected-timeline"])


@router.post("/generate-stream")
async def generate_projected_timeline_stream(
    request: TopicPredictionRequest,
    user: AuthenticatedUser = Depends(get_approved_user),  # noqa: B008
) -> StreamingResponse:
    enforce_rate_limit(user.id, "timeline", default_requests=20)
    await enforce_usage_quota(user, "timeline")
    if not request.appellant_brief.strip():
        raise HTTPException(status_code=422, detail="appellant_brief must not be empty.")
    if not request.appellee_brief.strip():
        raise HTTPException(status_code=422, detail="appellee_brief must not be empty.")

    # A memory stream wakes the response the moment the engine reports progress.
    send_events, receive_events = anyio.create_memory_object_stream[dict[str, Any]](math.inf)

    async def event_stream():
        outcome: list[PredictedTopicSets | BaseException] = []

        async def run() -> None:
            try:
                outcome.append(await get_engine().predict_agenda(request, send_events.send_nowait))
            except Exception as exc:
                outcome.append(exc)
            finally:
                await send_events.aclose()

        async with receive_events, anyio.create_task_group() as tg:
            tg.start_soon(run)
            async for event in receive_events:
                yield f"data: {json.dumps(event)}\n\n"

        result = outcome[0] if outcome else None
        if isinstance(result, PredictedTopicSets):
            yield f"data: {json.dumps({'type': 'done', 'data': result.model_dump()})}\n\n"
        else:
            if isinstance(result, BaseException) and not isinstance(result, EngineError):
                logger.error("Agenda prediction failed", exc_info=result)
            detail = (
                str(result)
                if isinstance(result, EngineError)
                else "Agenda generation failed. Please try again."
            )
            yield f"data: {json.dumps({'type': 'error', 'detail': detail})}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
