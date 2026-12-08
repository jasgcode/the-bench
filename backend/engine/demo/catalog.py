"""The demo bench: three judges and a small settings catalog.

Enough for the setup form to render every control it has. The judges'
questions come from ``hearing.py``; nothing here is a model prompt.
"""

from __future__ import annotations

from engine.models import (
    AgentResponse,
    AgentsListResponse,
    BenchEntry,
    JudgeInstructionsResponse,
    OptionEntry,
    QuestionTypeEntry,
    SettingEntry,
)

PANEL: tuple[AgentResponse, ...] = (
    AgentResponse(
        id="demo_presiding",
        name="Presiding Judge",
        color="#1f4e79",
        description="Keeps counsel on the questions presented and on time.",
        triggers=["scope", "relief", "time"],
        example_questions=["What exactly are you asking this court to do?"],
        extra_prompt="",
    ),
    AgentResponse(
        id="demo_textualist",
        name="Judge Marsh",
        color="#7a3e00",
        description="Starts from the text of the statute or rule.",
        triggers=["statute", "text", "definition"],
        example_questions=["Where in the text do you find that limit?"],
        extra_prompt="",
    ),
    AgentResponse(
        id="demo_pragmatist",
        name="Judge Okafor",
        color="#2e6b3a",
        description="Tests the rule against hypotheticals and consequences.",
        triggers=["hypothetical", "consequence", "line-drawing"],
        example_questions=["Where would you draw the line in the next case?"],
        extra_prompt="",
    ),
)

SYSTEM_PROMPT_TEMPLATE = (
    "The demo engine does not prompt a model. Its judges ask scripted questions "
    "built from the agenda. {name}: {description}"
)


def panel() -> AgentsListResponse:
    return AgentsListResponse(
        agents=list(PANEL),
        default_panel_ids=[agent.id for agent in PANEL],
        system_prompt_template=SYSTEM_PROMPT_TEMPLATE,
    )


SECTIONS = ("timing", "attitude", "responses")
"""Section ids the setup form has titles for (``frontend/.../benchSettings.ts``)."""

GAP_SECONDS = {"patient": 60, "standard": 35, "hot": 15}
"""How long the demo bench waits between questions, by the ``pace`` setting."""


def _choice(
    setting_id: str,
    section: str,
    title: str,
    description: str,
    options: list[OptionEntry],
    default: str,
    *,
    starred: bool = False,
    binds: str = "",
) -> SettingEntry:
    return SettingEntry(
        id=setting_id,
        section=section,
        title=title,
        description=description,
        starred=starred,
        kind="choice",
        default=[default],
        min=1,
        max=1,
        binds=binds,
        options=options,
    )


def judge_instructions() -> JudgeInstructionsResponse:
    return JudgeInstructionsResponse(
        version=1,
        sections=list(SECTIONS),
        settings=[
            _choice(
                "pace",
                "timing",
                "How often the bench asks",
                "The demo bench waits at least this long between questions.",
                [
                    OptionEntry(id="patient", label="Patient", description="About once a minute."),
                    OptionEntry(id="standard", label="Standard", description="Every half minute."),
                    OptionEntry(id="hot", label="Hot bench", description="As soon as it can."),
                ],
                "standard",
                starred=True,
            ),
            _choice(
                "first_question",
                "timing",
                "First question",
                "How long counsel speaks before the bench may interrupt.",
                [
                    OptionEntry(
                        id="immediately",
                        label="Immediately",
                        description="No protected opening.",
                        seconds=0,
                    ),
                    OptionEntry(
                        id="after_intro",
                        label="After the introduction",
                        description="Counsel gets two minutes first.",
                        seconds=120,
                    ),
                ],
                "after_intro",
                starred=True,
                binds="opening_block",
            ),
            _choice(
                "answer_window",
                "timing",
                "Time to answer",
                "How long counsel may answer before the bench asks again.",
                [
                    OptionEntry(id="short", label="Short", description="Ten seconds.", seconds=10),
                    OptionEntry(id="long", label="Long", description="Thirty seconds.", seconds=30),
                ],
                "long",
                binds="answer_window",
            ),
            _choice(
                "tone",
                "attitude",
                "Tone",
                "How the demo bench words its questions.",
                [
                    OptionEntry(id="neutral", label="Neutral", description="Plain and courteous."),
                    OptionEntry(id="brisk", label="Brisk", description="Short, never rude."),
                ],
                "neutral",
                starred=True,
            ),
            _choice(
                "hypotheticals",
                "responses",
                "Hypotheticals",
                "How often a question changes the facts.",
                [
                    OptionEntry(id="rarely", label="Rarely", description="Mostly the record."),
                    OptionEntry(id="often", label="Often", description="Most questions."),
                ],
                "rarely",
            ),
        ],
        benches=[
            BenchEntry(
                id="demo_standard",
                label="Standard demo bench",
                description="Questions every half minute after a two-minute opening.",
                default=True,
                values={
                    "pace": ["standard"],
                    "first_question": ["after_intro"],
                    "answer_window": ["long"],
                    "tone": ["neutral"],
                    "hypotheticals": ["rarely"],
                },
            ),
            BenchEntry(
                id="demo_hot",
                label="Hot demo bench",
                description="Interrupts early and often.",
                default=False,
                values={
                    "pace": ["hot"],
                    "first_question": ["immediately"],
                    "answer_window": ["short"],
                    "tone": ["brisk"],
                    "hypotheticals": ["often"],
                },
            ),
        ],
        question_types=[
            QuestionTypeEntry(
                id="clarify",
                title="Clarifying",
                purpose="Pin down counsel's position.",
                stages=["opening", "middle", "closing"],
                examples=["What is your best case for that?"],
                anticipated=["A one-sentence statement of the rule counsel wants."],
            ),
        ],
    )
