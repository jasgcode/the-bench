"""The engine contract: what the open backend asks of whatever runs the bench.

The open backend owns the plumbing: auth, sessions, quotas, the hearing
socket, speech in and out, document text. The engine owns every judgement:
what a brief says, what the bench will ask, when a judge speaks, how the
hearing scored. This module is the line between them.

An engine is a subclass of :class:`Engine`. ``engine/demo`` is the one that
ships here: scripted and deterministic, with no model calls. A proprietary
engine lives in its own package and is selected with ``BENCH_ENGINE`` (see
``engine/loader.py``). The routes and the socket only ever talk to the
contract, so swapping the engine changes the product without touching them.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable
from typing import Any, Protocol

from engine.models import (
    AgentsListResponse,
    BriefAnalysis,
    EngineStatus,
    JudgeInstructionsResponse,
    OpposingBriefDraft,
    PredictedTopicSets,
    SocraticFocus,
    SocraticReply,
    SocraticTurn,
    TopicPredictionRequest,
)


class EngineError(RuntimeError):
    """The engine tried and failed. Routes answer 502."""


class EngineUnavailableError(EngineError):
    """The engine does not offer this, or is not configured for it. Routes answer 503."""


AgendaEvent = Callable[[dict[str, Any]], None]
"""Progress sink for :meth:`Engine.predict_agenda`.

Each call becomes one server-sent event on the agenda stream. The frontend
reads ``{"type": "status", "data": {"phase": str, "detail": str}}``,
``{"type": "node", "data": {"id": int, "p": int, "d": int, "t": str}}`` and
``{"type": "agenda", "data": <TopicPrediction>}``. The route sends ``done``
and ``error`` itself.
"""


class Hearing(Protocol):
    """One live hearing connection, as the transport hands it to an engine.

    Everything an engine may do to the outside world during a hearing goes
    through here, so the transport keeps its guarantees: frames are sent in
    order, spoken turns never overlap, every cost is charged to this
    hearing's budget, and all work stops when the socket closes.
    """

    hearing_id: str
    """The client's id for this hearing (unique per user)."""

    user_id: str
    """The authenticated subject. Use it to key per-user state, never trust it from a frame."""

    @property
    def phase(self) -> str:
        """``SETUP``, ``READY``, ``RECORDING``, ``PAUSED`` or ``ENDED``."""
        ...

    @property
    def elapsed_recording_seconds(self) -> float:
        """Seconds since counsel first started speaking; 0 before that."""
        ...

    async def send(self, frame: dict[str, Any]) -> None:
        """Send one frame to the browser. Never raises when the client has gone."""
        ...

    async def speak(self, frame: dict[str, Any], *, text: str, speaker: str) -> None:
        """Synthesize ``text``, attach the audio to ``frame["data"]``, send it in turn.

        Adds ``audio``, ``audio_format`` and ``visemes`` to the frame's data. If the
        hearing's speech budget is spent or the voice fails, the frame goes as
        text. Holds this hearing's voice until the turn has roughly finished
        playing, so two spoken frames are never sent on top of each other.
        """
        ...

    def start_soon(self, fn: Callable[..., Awaitable[Any]], *args: Any) -> None:
        """Run background work in the connection's task group; cancelled at close."""
        ...

    def charge(self, resource: str, amount: int = 1) -> bool:
        """Spend from this hearing's budget. False means the allowance is gone.

        Resources the transport knows: ``analysis_calls``, ``evaluation_calls``,
        ``tts_chars``. An engine must not call a paid model when this says no.
        """
        ...

    async def check_quota(self, action: str) -> bool:
        """Take one unit of the user's durable quota for ``action`` (e.g. ``evaluation``)."""
        ...


class HearingSession(ABC):
    """An engine's state for one live hearing. Every handler has a safe default.

    The transport calls these in the order the browser's frames arrive, one at
    a time. Long work belongs in :meth:`Hearing.start_soon`, so the socket
    keeps reading while the bench deliberates.
    """

    evaluation_timeout_seconds: float = 120.0
    """How long the transport keeps the socket open after ``end_hearing``."""

    def __init__(self, hearing: Hearing) -> None:
        self.hearing = hearing

    async def configure(self, config: dict[str, Any]) -> dict[str, Any]:
        """The ``config`` frame: panel, briefs, timers, settings. Returns extra ``config_ack``."""
        return {}

    async def set_agenda(self, agenda: dict[str, Any]) -> dict[str, Any]:
        """The ``set_agenda`` frame. Returns extra ``agenda_set_ack`` data.

        ``agenda["opening_delivered"]`` is true when the browser is resuming a
        hearing whose opening it already played.
        """
        return {}

    async def counsel_spoke(self, text: str) -> None:
        """One final transcript of counsel's speech, already echoed to the browser."""

    async def phase_changed(self, previous: str, phase: str) -> None:
        """The hearing moved between phases. Called after the transport records it."""

    async def update_panel(self, agents: list[dict[str, Any]]) -> int:
        """The ``update_agents`` frame. Returns the panel size now seated."""
        return len(agents)

    async def end(self, payload: dict[str, Any]) -> None:
        """Counsel ended the hearing; ``payload`` is the ``end_hearing`` frame's data.

        The transport has already sent ``phase_update: ENDED`` and
        ``hearing_evaluation: running``. The engine must finish with exactly one
        ``hearing_evaluation`` frame whose ``status`` is ``done`` (with an
        ``evaluation``), or ``insufficient``, ``limit``, ``unavailable`` or
        ``error`` (with a ``message``).
        """
        await self.hearing.send(
            {
                "type": "hearing_evaluation",
                "data": {"status": "unavailable", "message": "This engine does not score."},
            }
        )

    async def close(self) -> None:
        """The connection is gone. Release anything keyed by this hearing."""


class Engine(ABC):
    """Everything the open backend asks of the bench. One instance per process."""

    @abstractmethod
    def status(self) -> EngineStatus:
        """Identity and readiness. Cheap: called by ``/ready`` and ``/api/features``."""

    async def startup(self) -> None:
        """Called once at boot. Probe dependencies here; raise to refuse to start."""

    async def shutdown(self) -> None:
        """Called once at shutdown."""

    @abstractmethod
    def panel(self) -> AgentsListResponse:
        """The judges a hearing may seat, and the default panel."""

    @abstractmethod
    def judge_instructions(self) -> JudgeInstructionsResponse:
        """The bench-settings catalog for the setup form. Labels only, never prompt text."""

    @abstractmethod
    async def analyze_brief(self, text: str, *, prompt: str | None) -> BriefAnalysis:
        """Read a brief's extracted text. ``prompt`` is counsel's optional instruction."""

    @abstractmethod
    async def draft_opposing_brief(self, source_text: str, side: str) -> OpposingBriefDraft:
        """Write the other party's brief. ``side`` is the drafted brief's party."""

    @abstractmethod
    async def predict_agenda(
        self, request: TopicPredictionRequest, emit: AgendaEvent
    ) -> PredictedTopicSets:
        """Predict the topics the bench will raise, reporting progress through ``emit``."""

    @abstractmethod
    async def socratic_reply(
        self, topic: str, focus: SocraticFocus, turns: list[SocraticTurn]
    ) -> SocraticReply:
        """Feedback on counsel's last answer, and the next question."""

    def validate_hearing_config(self, config: dict[str, Any]) -> None:
        """Reject a ``config`` frame this engine cannot run, by raising ``ValueError``.

        The transport has already bounded the frame's size and the shape of the
        fields it knows. Raising closes the socket with 1008.
        """

    @abstractmethod
    def open_hearing(self, hearing: Hearing) -> HearingSession:
        """Start the engine's side of one hearing connection."""
