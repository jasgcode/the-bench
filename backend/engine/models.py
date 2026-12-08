"""Vocabulary the engine contract speaks: what an engine returns to the routes.

These are wire types. The routes return them unchanged, so their names are the
OpenAPI schema names the frontend's generated client is typed against. Rename
one and ``frontend/src/api/types.ts`` changes with it.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

# --- The judge panel ---------------------------------------------------------


class AgentResponse(BaseModel):
    id: str
    name: str
    color: str
    description: str
    triggers: list[str]
    example_questions: list[str]
    extra_prompt: str
    version: int = 1
    is_custom: bool = False
    voice_id: str = ""


class AgentsListResponse(BaseModel):
    agents: list[AgentResponse]
    default_panel_ids: list[str] = Field(
        description="Canonical full-accuracy panel order used during hearing setup.",
    )
    system_prompt_template: str = Field(
        description=(
            "A template the engine may serve so the setup UI can show how a judge's "
            "fields are used. Slots in braces are filled from the agent's fields."
        ),
    )


# --- Judge instructions (the bench-settings form) -----------------------------


class OptionEntry(BaseModel):
    id: str
    label: str
    description: str
    seconds: int | None = Field(
        default=None, description="For a bound setting: the timer value this option sets."
    )
    seconds_before_end: int | None = Field(
        default=None,
        description="For a bound setting: the timer runs until this long before time is up.",
    )


class SettingEntry(BaseModel):
    id: str
    section: str
    title: str
    description: str
    starred: bool
    kind: str = Field(description="'choice' (one option) or 'multi' (min to max options).")
    default: list[str]
    min: int
    max: int
    binds: str = Field(
        description=(
            "'' for a setting sent in the config frame's judge_settings. 'opening_block' or "
            "'answer_window' for a shortcut that sets appellant_block_seconds or "
            "interruption_delay_sec instead."
        ),
    )
    options: list[OptionEntry]


class BenchEntry(BaseModel):
    id: str
    label: str
    description: str
    default: bool
    values: dict[str, list[str]]


class QuestionTypeEntry(BaseModel):
    id: str
    title: str
    purpose: str
    stages: list[str]
    examples: list[str]
    anticipated: list[str]


class JudgeInstructionsResponse(BaseModel):
    version: int
    sections: list[str]
    settings: list[SettingEntry]
    benches: list[BenchEntry]
    question_types: list[QuestionTypeEntry]


# --- Briefs -------------------------------------------------------------------


class BriefAnalysis(BaseModel):
    """What the engine read in a brief. The route adds the file's own facts."""

    suggested_title: str
    model_output: str = Field(description="Markdown the review panel shows.")
    model: str = Field(description="Which engine produced this; shown, never parsed.")
    structured_brief: dict[str, list[str] | str] | None = Field(
        default=None,
        description=(
            "parties, claims, cited_cases, argument_bullets, strengths, weaknesses (lists) "
            "and summary (string). Absent when the engine could not structure the brief."
        ),
    )


class OpposingBriefDraft(BaseModel):
    """The other side's brief, written by the engine from counsel's."""

    text: str
    analysis: BriefAnalysis | None
    model: str
    source_truncated: bool
    draft_truncated: bool


# --- The predicted agenda -------------------------------------------------------


class TopicPredictionRequest(BaseModel):
    """Request body for generating predicted judge topic agendas."""

    appellant_brief: str = Field(min_length=1, max_length=500_000)
    appellee_brief: str = Field(min_length=1, max_length=500_000)
    num_predictions: int = Field(default=5, ge=1, le=10)
    proceeding_type: str = Field(default="appellate argument", min_length=1, max_length=100)
    seed: int | None = None


class JudgeTopic(BaseModel):
    """A single topic the bench is predicted to raise."""

    order: int
    title: str
    description: str
    target: Literal["petitioner", "respondent", "both"]


class TopicPrediction(BaseModel):
    """One predicted agenda: the topics a judge would cover through one lens."""

    prediction_id: int
    lens: str
    rationale: str
    topics: list[JudgeTopic]


class PredictedTopicSets(BaseModel):
    """Case summary plus N predicted agendas.

    ``mcts_tree`` is a legacy field some engines fill with a node/edge snapshot
    of their search for the setup animation. ``full_topic_pool`` is every
    candidate topic the engine considered, which it may draw on mid-hearing.
    """

    case_summary: str
    key_legal_issues: list[str]
    predictions: list[TopicPrediction]
    total_predictions: int
    mcts_tree: dict | None = None
    full_topic_pool: list[dict] | None = None


# --- Socratic study -------------------------------------------------------------

SocraticFocus = Literal["doctrine", "application", "counterargument"]
TutorSource = Literal["model", "fallback"]


class SocraticTurn(BaseModel):
    question: str
    answer: str
    feedback: str | None = None


class SocraticReply(BaseModel):
    feedback: str | None
    question: str
    source: TutorSource


# --- Status ---------------------------------------------------------------------


class EngineStatus(BaseModel):
    """What ``/api/features`` and the services panel say about the engine."""

    name: str = Field(description="The engine's id, e.g. 'demo'.")
    label: str = Field(description="Human-readable name for the services panel.")
    ready: bool = Field(description="False when the engine cannot serve a hearing.")
    detail: str = ""
    capabilities: dict[str, bool] = Field(
        default_factory=dict,
        description="Optional features this engine offers, keyed by feature name.",
    )
