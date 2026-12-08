"""``WS /ws/multi-agent/{hearing_id}``: the live hearing transport.

The route owns everything that is not judgement. It authenticates the dial
with a single-use ticket, holds the one-hearing-per-user slot, charges the
hearing's budget, turns audio into text, keeps the phase, and bounds every
frame. Each frame then goes to the engine's ``HearingSession``.

Close codes: 1008 bad frame, 4001 ticket refused, 4003 origin or id refused,
4008 slot taken or a hearing limit reached, 4009 usage quota reached.
"""

from __future__ import annotations

import contextlib
import logging
import os
import time
from collections.abc import MutableMapping
from typing import Any

import anyio
from anyio.abc import TaskGroup
from fastapi import WebSocket, WebSocketDisconnect

from domain.auth.websocket_tickets import websocket_ticket_store
from domain.hearing_socket.connection import LiveHearing, hearings
from domain.hearing_socket.frames import (
    SESSION_ID_RE,
    ClientFrame,
    is_transcription_noise,
    parse_client_frame,
)
from engine import HearingSession, get_engine
from services.bench_voice import parse_bench_voice, select_voice
from services.hearing_budget import BudgetMetric, hearing_budget
from services.stt_provider import LiveSTTProvider, get_stt_provider
from services.usage_quota import check_usage_quota

logger = logging.getLogger("the-bench.hearing")

QUOTA_EXCEEDED_CLOSE_CODE = 4009
_PCM_TRANSCRIBE_BYTES = 96_000  # ~3 s of 16 kHz mono PCM16 per batch transcription
_PCM_FORMATS = {"pcm", "pcm16", "raw"}


def _origin_allowed(origin: str | None) -> bool:
    if os.getenv("APP_ENV", "").strip().lower() != "production":
        return True
    allowed = {v.strip() for v in os.getenv("CORS_ORIGINS", "").split(",") if v.strip()}
    return bool(origin) and origin in allowed


def _connection_seconds() -> int:
    raw = os.getenv("MAX_HEARING_CONNECTION_SECONDS", "").strip()
    try:
        configured = int(raw) if raw else 1800
    except ValueError:
        configured = 1800
    return min(max(configured, 60), 7200)


async def _reject(websocket: WebSocket, hearing_id: str, code: int, reason: str) -> None:
    """Accept, then close with a code the browser can read.

    Closing before ``accept()`` makes the server answer the upgrade with a
    bare 403, which browsers report as a codeless 1006.
    """
    logger.warning("[hearing] rejected hearing=%s code=%d", hearing_id, code)
    try:
        await websocket.accept()
    except Exception:
        return
    with contextlib.suppress(Exception):
        await websocket.close(code=code, reason=reason)


class _HearingLimitError(Exception):
    def __init__(self, what: str) -> None:
        super().__init__(what)
        self.what = what


async def hearing_websocket(websocket: WebSocket, session_id: str) -> None:
    if not SESSION_ID_RE.fullmatch(session_id) or not _origin_allowed(
        websocket.headers.get("origin")
    ):
        await _reject(websocket, session_id, 4003, "Connection not allowed")
        return
    user = websocket_ticket_store.consume(getattr(websocket.state, "ws_ticket", ""), session_id)
    if user is None:
        await _reject(websocket, session_id, 4001, "Authentication failed")
        return
    key = f"{user.id}:{session_id}"
    if not hearings.try_reserve(user.id, key):
        await _reject(websocket, session_id, 4008, "An active hearing already exists")
        return
    # Quota after the reservation, so a dial that loses the slot spends nothing.
    if not await check_usage_quota(user, "hearing"):
        hearings.release(key)
        await _reject(websocket, session_id, QUOTA_EXCEEDED_CLOSE_CODE, "Beta usage limit reached")
        return

    try:
        await websocket.accept()
    except BaseException:
        hearings.release(key)
        raise

    session: HearingSession | None = None
    try:
        async with anyio.create_task_group() as tg:
            live = LiveHearing(
                key=key,
                hearing_id=session_id,
                user_id=user.id,
                user=user,
                websocket=websocket,
                spawn=tg.start_soon,
                stt_provider=get_stt_provider(),
            )
            hearings.attach(live)
            session = get_engine().open_hearing(live)
            loop = _HearingLoop(live, session, tg)
            await loop.run()
            # However the loop ended, stop the engine's work with it so the slot
            # frees now rather than when the last model call returns.
            tg.cancel_scope.cancel()
    except WebSocketDisconnect:
        pass
    except BaseException as exc:
        logger.error("[hearing] socket error: %s", type(exc).__name__, exc_info=True)
    finally:
        if session is not None:
            with contextlib.suppress(Exception):
                await session.close()
        hearings.release(key)


class _HearingLoop:
    def __init__(self, live: LiveHearing, session: HearingSession, tg: TaskGroup):
        self.live = live
        self.session = session
        self.tg = tg
        self.deadline = time.monotonic() + _connection_seconds()
        self.ended = False

    async def run(self) -> None:
        ws = self.live.websocket
        while True:
            remaining = self.deadline - time.monotonic()
            message: MutableMapping[str, Any] | None = None
            if remaining > 0:
                with anyio.move_on_after(remaining):
                    message = await ws.receive()
            if message is None:
                await ws.close(code=4008, reason="Maximum hearing duration reached")
                return
            if message.get("type") == "websocket.disconnect":
                return
            if "text" not in message:
                continue
            try:
                frame = parse_client_frame(message["text"])
                if frame.type == "config":
                    get_engine().validate_hearing_config(frame.data)
            except ValueError:
                await ws.close(code=1008, reason="Invalid client message")
                return
            try:
                self._charge("messages", 1)
                await self.dispatch(frame)
            except _HearingLimitError as limit:
                await self.live.send(
                    {
                        "type": "hearing_limit",
                        "data": {"message": f"This hearing reached its {limit.what} limit."},
                    }
                )
                await ws.close(code=4008, reason=f"Hearing {limit.what} limit reached")
                return

    def _charge(self, resource: BudgetMetric, amount: int) -> None:
        if not hearing_budget.consume(self.live.key, resource, amount, owner=self.live.user_id):
            what = resource.replace("_chars", "").replace("_bytes", "").rstrip("s")
            raise _HearingLimitError(what)

    async def dispatch(self, frame: ClientFrame) -> None:
        live, data = self.live, frame.data
        match frame.type:
            case "config":
                voice = select_voice(live.key, parse_bench_voice(data.get("bench_voice")))
                live.phase = "READY"
                extra = await self.session.configure(data)
                await live.send(
                    {
                        "type": "config_ack",
                        "data": {
                            "status": "ready",
                            "agent_count": len(data.get("agents", [])),
                            "backend": None,
                            "bench_voice": voice.id if voice else None,
                            **extra,
                        },
                    }
                )
            case "set_agenda":
                extra = await self.session.set_agenda(data)
                await live.send(
                    {
                        "type": "agenda_set_ack",
                        "data": {"tracker_ready": False, "topics_indexed": 0, **extra},
                    }
                )
            case "browser_transcript":
                await self.counsel_said(str(data.get("text", "")))
            case "audio":
                await self.audio(frame)
            case "phase_change":
                await self.phase_change(data)
            case "end_hearing":
                await self.end(data)
            case "update_agents":
                count = await self.session.update_panel(data.get("agents", []))
                await live.send({"type": "agents_updated", "data": {"agent_count": count}})

    async def counsel_said(self, text: str) -> None:
        text = text.strip()
        if self.live.phase != "RECORDING" or is_transcription_noise(text):
            return
        self._charge("transcript_chars", len(text))
        await self.live.send({"type": "transcript_update", "data": {"text": text}})
        await self.session.counsel_spoke(text)

    async def audio(self, frame: ClientFrame) -> None:
        live, audio = self.live, frame.audio
        self._charge("audio_bytes", len(audio))
        if len(audio) <= 10:
            return
        audio_format = str(frame.data.get("format", "pcm16")).lower()
        stt = live.stt_provider
        if isinstance(stt, LiveSTTProvider):
            if audio_format in _PCM_FORMATS:
                stt.send_audio(live.key, audio)
            return
        if audio_format in _PCM_FORMATS:
            live.pcm_buffer.extend(audio)
            if len(live.pcm_buffer) < _PCM_TRANSCRIBE_BYTES:
                return
            pcm = bytes(live.pcm_buffer)
            live.pcm_buffer.clear()
            await self.counsel_said(await stt.transcribe(pcm, "pcm"))
        elif audio[:4] == b"\x1a\x45\xdf\xa3":
            await self.counsel_said(await stt.transcribe(audio, "webm"))
        elif audio[4:8] == b"ftyp":
            await self.counsel_said(await stt.transcribe(audio, "mp4"))

    async def phase_change(self, data: dict[str, Any]) -> None:
        live = self.live
        if live.phase == "ENDED":
            await live.send({"type": "phase_update", "data": {"phase": "ENDED"}})
            return
        previous, phase = live.phase, str(data["phase"])
        browser_stt = str(data.get("stt_source", "backend")).lower() == "browser"
        if (
            phase == "RECORDING"
            and not browser_stt
            and isinstance(live.stt_provider, LiveSTTProvider)
        ):
            if await live.stt_provider.start_session(live.key):
                self.tg.start_soon(self._drain_live_stt)
            else:
                await live.send(
                    {
                        "type": "stt_error",
                        "data": {
                            "message": "Speech-to-text is temporarily unavailable. "
                            "Please wait briefly and try again."
                        },
                    }
                )
        live.phase = phase
        if phase == "RECORDING" and live.recording_started_at is None:
            live.recording_started_at = time.monotonic()
        await live.send({"type": "phase_update", "data": {"phase": phase}})
        await self.session.phase_changed(previous, phase)

    async def _drain_live_stt(self) -> None:
        live = self.live
        while live.phase == "RECORDING" and isinstance(live.stt_provider, LiveSTTProvider):
            await anyio.sleep(0.1)
            text = live.stt_provider.get_transcript(live.key)
            if text:
                try:
                    await self.counsel_said(text)
                except _HearingLimitError:
                    with contextlib.suppress(Exception):
                        await live.websocket.close(code=4008, reason="Hearing transcript limit")
                    return

    async def end(self, data: dict[str, Any]) -> None:
        if self.ended:  # one evaluation per connection
            return
        self.ended = True
        live = self.live
        previous = live.phase
        live.phase = "ENDED"
        await live.send({"type": "phase_update", "data": {"phase": "ENDED"}})
        await live.send({"type": "hearing_evaluation", "data": {"status": "running"}})
        await self.session.phase_changed(previous, "ENDED")
        # The evaluation outlives the hearing clock; keep the socket open for it.
        self.deadline = max(
            self.deadline, time.monotonic() + self.session.evaluation_timeout_seconds + 30
        )
        self.tg.start_soon(self._evaluate, data)

    async def _evaluate(self, data: dict[str, Any]) -> None:
        try:
            with anyio.fail_after(self.session.evaluation_timeout_seconds):
                await self.session.end(data)
        except Exception as exc:
            logger.warning("[hearing] evaluation failed: %s", type(exc).__name__)
            self.ended = False  # only a failed evaluation may be retried
            await self.live.send(
                {
                    "type": "hearing_evaluation",
                    "data": {"status": "error", "message": "The evaluation could not finish."},
                }
            )
