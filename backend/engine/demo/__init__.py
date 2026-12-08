"""The demo engine: a complete, scripted bench with no model calls.

It exists so the open repository runs end to end with nothing but this
checkout, and so the frontend has a deterministic bench to test against. It
reads briefs with string rules, predicts an agenda from their point
headings, asks scripted questions on a timer, and scores delivery by
counting. Every surface it fills says it is the demo.
"""

from __future__ import annotations

from typing import Literal, cast

from engine.contract import AgendaEvent, Engine, EngineUnavailableError, Hearing, HearingSession
from engine.demo import catalog, reading
from engine.demo.hearing import DemoHearing
from engine.models import (
    AgentsListResponse,
    BriefAnalysis,
    EngineStatus,
    JudgeInstructionsResponse,
    JudgeTopic,
    OpposingBriefDraft,
    PredictedTopicSets,
    SocraticFocus,
    SocraticReply,
    SocraticTurn,
    TopicPrediction,
    TopicPredictionRequest,
)

MODEL = "demo-engine"
Target = Literal["petitioner", "respondent", "both"]

_SOCRATIC = {
    "doctrine": (
        "State the rule in one sentence. What are its elements?",
        "Which case first stated that rule, and what were its facts?",
        "What is the strongest exception to the rule?",
    ),
    "application": (
        "Which fact in your problem does the most work under that rule?",
        "Change that fact. Does the outcome change?",
        "What would the other side say that fact proves?",
    ),
    "counterargument": (
        "What is the best argument against your position?",
        "Which authority does that argument rely on, and how do you distinguish it?",
        "If the court accepted the counterargument, what would the rule be?",
    ),
}


class DemoEngine(Engine):
    def status(self) -> EngineStatus:
        return EngineStatus(
            name="demo",
            label="Demo engine (scripted, no AI)",
            ready=True,
            detail="Questions are scripted and scores count words. Set BENCH_ENGINE to swap.",
            capabilities={"opposing_brief": False, "evaluation": True, "socratic": True},
        )

    def panel(self) -> AgentsListResponse:
        return catalog.panel()

    def judge_instructions(self) -> JudgeInstructionsResponse:
        return catalog.judge_instructions()

    async def analyze_brief(self, text: str, *, prompt: str | None) -> BriefAnalysis:
        points = reading.headings(text)
        cases = reading.cited_cases(text)
        summary = reading.summary(text)
        bullets = "\n".join(f"- {point}" for point in points) or "- No point headings found."
        output = (
            f"**Demo reading.** The demo engine pulls headings and citations with string "
            f"rules; it does not read the argument.\n\n**Points**\n{bullets}\n\n"
            f"**Cases cited:** {len(cases)}"
        )
        return BriefAnalysis(
            suggested_title=reading.title(text),
            model_output=output,
            model=MODEL,
            structured_brief={
                "parties": [],
                "claims": points[:4],
                "cited_cases": cases,
                "argument_bullets": points,
                "strengths": [],
                "weaknesses": [],
                "summary": summary,
            },
        )

    async def draft_opposing_brief(self, source_text: str, side: str) -> OpposingBriefDraft:
        raise EngineUnavailableError("The demo engine does not draft briefs. Upload both sides.")

    async def predict_agenda(
        self, request: TopicPredictionRequest, emit: AgendaEvent
    ) -> PredictedTopicSets:
        emit({"type": "status", "data": {"phase": "reading", "detail": "Reading point headings"}})
        sides = (
            ("Appellant's points", request.appellant_brief, "respondent"),
            ("Appellee's points", request.appellee_brief, "petitioner"),
        )
        predictions: list[TopicPrediction] = []
        pool: list[dict] = []
        node = 0
        for prediction_id, (lens, brief, target) in enumerate(sides):
            emit({"type": "node", "data": {"id": node, "p": -1, "d": 0, "t": lens}})
            root = node
            node += 1
            topics = []
            for order, heading in enumerate(reading.headings(brief, limit=5), start=1):
                topics.append(
                    JudgeTopic(
                        order=order,
                        title=heading[:80],
                        description=f"The bench tests this point: {heading}",
                        target=cast("Target", target),
                    )
                )
                pool.append({"title": heading[:80], "description": "", "lens": lens})
                emit({"type": "node", "data": {"id": node, "p": root, "d": 1, "t": heading[:80]}})
                node += 1
            prediction = TopicPrediction(
                prediction_id=prediction_id,
                lens=lens,
                rationale="Taken in order from the brief's own point headings.",
                topics=topics,
            )
            emit({"type": "agenda", "data": prediction.model_dump()})
            predictions.append(prediction)
        predictions = predictions[: request.num_predictions]
        return PredictedTopicSets(
            case_summary=reading.summary(request.appellant_brief)
            or "The demo engine could not summarise this case.",
            key_legal_issues=[t.title for p in predictions for t in p.topics][:5],
            predictions=predictions,
            total_predictions=len(predictions),
            full_topic_pool=pool,
        )

    async def socratic_reply(
        self, topic: str, focus: SocraticFocus, turns: list[SocraticTurn]
    ) -> SocraticReply:
        bank = _SOCRATIC[focus]
        question = bank[len(turns) % len(bank)]
        feedback = (
            "Noted. The demo tutor does not grade answers; it walks a fixed sequence."
            if turns
            else None
        )
        return SocraticReply(feedback=feedback, question=f"{question} ({topic})", source="fallback")

    def open_hearing(self, hearing: Hearing) -> HearingSession:
        return DemoHearing(hearing)


__all__ = ["DemoEngine"]
