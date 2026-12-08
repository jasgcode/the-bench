"""The demo bench in a live hearing: an opening, scripted questions, a demo score.

Deterministic and free. Questions are drawn in order from the agenda the
browser sent, then from a fixed bank. Timing comes from the hearing's own
settings: the protected opening (``appellant_block_seconds``), the pace
setting, and counsel's argument clock (``argument_seconds``).
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from engine.contract import Hearing, HearingSession
from engine.demo.catalog import GAP_SECONDS, PANEL
from engine.demo.scoring import demo_evaluation

OPENING = (
    "Good morning, counsel. This is a practice bench run by the demo engine, "
    "so its questions are scripted. You may proceed when ready."
)

FALLBACK_QUESTIONS = (
    "Counsel, what is the narrowest ground on which you can win?",
    "What is your best authority for that proposition?",
    "How do you answer the strongest point in your opponent's brief?",
    "If we agree with you, what rule are we announcing for the next case?",
    "What standard of review applies, and why does it favour you?",
    "Is there anything in the record that cuts against you on this point?",
)


@dataclass
class BenchState:
    """What the demo bench knows about one hearing."""

    panel: list[dict[str, Any]] = field(default_factory=list)
    topics: list[str] = field(default_factory=list)
    gap_seconds: float = GAP_SECONDS["standard"]
    opening_block_seconds: float = 120.0
    argument_seconds: float | None = None
    words_since_question: int = 0
    last_question_at: float | None = None
    questions_asked: int = 0
    counsel_turns: list[tuple[float, str]] = field(default_factory=list)


def should_ask(state: BenchState, elapsed: float, now: float) -> bool:
    """Whether the demo bench interrupts counsel now.

    Called after every final transcript of counsel's speech. ``elapsed`` is
    seconds since counsel started; ``now`` is a monotonic clock reading.
    """
    if elapsed < state.opening_block_seconds:
        return False
    if state.argument_seconds is not None and elapsed >= state.argument_seconds:
        return False
    if state.last_question_at is not None and now - state.last_question_at < state.gap_seconds:
        return False
    return state.words_since_question >= 25


class DemoHearing(HearingSession):
    evaluation_timeout_seconds = 10.0

    def __init__(self, hearing: Hearing) -> None:
        super().__init__(hearing)
        self.state = BenchState()

    async def configure(self, config: dict[str, Any]) -> dict[str, Any]:
        state = self.state
        agents = [a for a in config.get("agents", []) if isinstance(a, dict) and a.get("id")]
        state.panel = agents or [agent.model_dump() for agent in PANEL]
        block = config.get("appellant_block_seconds")
        if isinstance(block, int | float) and block >= 0:
            state.opening_block_seconds = float(block)
        seconds = config.get("argument_seconds")
        if isinstance(seconds, int | float) and seconds > 0:
            state.argument_seconds = float(seconds)
        settings = config.get("judge_settings")
        if isinstance(settings, dict):
            pace = settings.get("pace")
            if isinstance(pace, list) and pace and pace[0] in GAP_SECONDS:
                state.gap_seconds = GAP_SECONDS[pace[0]]
        return {"agent_count": len(state.panel), "backend": "demo"}

    async def set_agenda(self, agenda: dict[str, Any]) -> dict[str, Any]:
        topics: list[str] = []
        for item in agenda.get("agenda_items", []) or []:
            for topic in item.get("topics", []) if isinstance(item, dict) else []:
                title = topic.get("title") if isinstance(topic, dict) else None
                if isinstance(title, str) and title.strip() and title not in topics:
                    topics.append(title.strip())
        self.state.topics = topics[:20]
        if not agenda.get("opening_delivered"):
            self.hearing.start_soon(self._open)
        return {"tracker_ready": False, "topics_indexed": len(topics)}

    async def _open(self) -> None:
        await self.hearing.speak(
            {
                "type": "hearing_opening",
                "data": {"speaker": "judge", "role": "Presiding judge", "text": OPENING},
            },
            text=OPENING,
            speaker="judge",
        )

    async def counsel_spoke(self, text: str) -> None:
        state = self.state
        elapsed = self.hearing.elapsed_recording_seconds
        state.counsel_turns.append((elapsed, text))
        state.words_since_question += len(text.split())
        now = time.monotonic()
        if self.hearing.phase != "RECORDING" or not should_ask(state, elapsed, now):
            return
        state.last_question_at = now
        state.words_since_question = 0
        question, judge = self._next_question()
        state.questions_asked += 1
        self.hearing.start_soon(self._ask, question, judge)

    def _next_question(self) -> tuple[str, dict[str, Any]]:
        state = self.state
        index = state.questions_asked
        judge = state.panel[index % len(state.panel)]
        if index < len(state.topics):
            topic = state.topics[index]
            return f"Counsel, turn to {topic}. How does that point come out your way?", judge
        bank_index = (index - len(state.topics)) % len(FALLBACK_QUESTIONS)
        return FALLBACK_QUESTIONS[bank_index], judge

    async def _ask(self, question: str, judge: dict[str, Any]) -> None:
        await self.hearing.speak(
            {
                "type": "agent_question",
                "data": {
                    "agent_id": str(judge.get("id", "")),
                    "agent_name": str(judge.get("name", "Judge")),
                    "color": str(judge.get("color", "#1f4e79")),
                    "question": question,
                    "selected": True,
                    "question_type": "clarify",
                    "follow_up": False,
                    "timestamp": datetime.now(UTC).strftime("%H:%M:%S"),
                },
            },
            text=question,
            speaker="judge",
        )

    async def update_panel(self, agents: list[dict[str, Any]]) -> int:
        seated = [a for a in agents if isinstance(a, dict) and a.get("id")]
        if seated:
            self.state.panel = seated
        return len(self.state.panel)

    async def end(self, payload: dict[str, Any]) -> None:
        turns = self.state.counsel_turns
        words = sum(len(text.split()) for _, text in turns)
        if words < 40:
            await self.hearing.send(
                {
                    "type": "hearing_evaluation",
                    "data": {
                        "status": "insufficient",
                        "message": "Say at least a few sentences before ending for a score.",
                    },
                }
            )
            return
        await self.hearing.send(
            {
                "type": "hearing_evaluation",
                "data": {
                    "status": "done",
                    "evaluation": demo_evaluation(turns, self.state.questions_asked),
                },
            }
        )
