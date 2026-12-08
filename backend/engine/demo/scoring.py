"""A demo score sheet built from counting, not judging.

It fills every part of the evaluation view (sections, rows, quoted
evidence, delivery signals, a drill) so the frontend can be developed and
tested without an engine. The rows measure only what arithmetic can: pace,
filler words, how long counsel ran without a break. Every sheet carries a
notice saying so.
"""

from __future__ import annotations

import re
from typing import Any

_FILLERS = re.compile(r"\b(um+|uh+|like|you know|sort of|kind of|basically)\b", re.IGNORECASE)
NOTICE = (
    "Scored by the demo engine, which counts words and fillers. It does not "
    "assess the law or the argument."
)


def _clock(seconds: float) -> str:
    whole = max(int(seconds), 0)
    return f"{whole // 60}:{whole % 60:02d}"


def _moment(index: int, at: float, text: str) -> dict[str, Any]:
    return {"turn": f"C{index + 1}", "at": _clock(at), "speaker": "counsel", "quote": text[:240]}


def _band(value: float, good: tuple[float, float], fair: tuple[float, float]) -> int:
    if good[0] <= value <= good[1]:
        return 3
    if fair[0] <= value <= fair[1]:
        return 2
    return 1


_LABELS = {1: "Developing", 2: "Competent", 3: "Strong"}


def _row(row_id: str, title: str, score: int, rationale: str, evidence: list) -> dict[str, Any]:
    return {
        "id": row_id,
        "title": title,
        "summary": rationale,
        "score": score,
        "status": "scored",
        "label": _LABELS[score],
        "descriptor": "",
        "rationale": rationale,
        "evidence": evidence[:3],
        "adjustments": [],
        "red_flag": False,
    }


def demo_evaluation(turns: list[tuple[float, str]], questions_asked: int) -> dict[str, Any]:
    """The evaluation frame's ``evaluation`` object, snake_case as on the wire."""
    words = sum(len(text.split()) for _, text in turns)
    span = max(turns[-1][0] - turns[0][0], 1.0) if len(turns) > 1 else 60.0
    wpm = round(words / (span / 60.0))
    fillers = sum(len(_FILLERS.findall(text)) for _, text in turns)
    filler_rate = round(100 * fillers / max(words, 1), 1)
    longest_index, longest = max(enumerate(turns), key=lambda item: len(item[1][1].split()))
    longest_words = len(longest[1].split())

    pace = _band(wpm, (120, 170), (100, 190))
    filler = 3 if filler_rate < 1 else 2 if filler_rate < 3 else 1
    stretch = _band(longest_words, (0, 90), (0, 160))
    filler_moments = [
        _moment(i, at, text) for i, (at, text) in enumerate(turns) if _FILLERS.search(text)
    ]
    rows = [
        _row(
            "D1",
            "Pace",
            pace,
            f"About {wpm} words a minute. The demo bench treats 120 to 170 as conversational.",
            [_moment(0, turns[0][0], turns[0][1])],
        ),
        _row(
            "D2",
            "Filler words",
            filler,
            f"{fillers} filler words, {filler_rate} per hundred.",
            filler_moments,
        ),
        _row(
            "D3",
            "Room for the bench",
            stretch,
            f"The longest unbroken stretch ran {longest_words} words.",
            [_moment(longest_index, longest[0], longest[1])],
        ),
    ]
    average = round(sum(r["score"] for r in rows) / len(rows), 2)
    return {
        "rubric_version": 1,
        "rubric_title": "Demo delivery sheet",
        "court": {"id": "demo", "name": "Demo court", "draft": True, "origin": "default"},
        "sections": [
            {
                "id": "D",
                "title": "Delivery",
                "question": "Could the bench follow counsel and get a word in?",
                "average": average,
                "rows": rows,
            }
        ],
        "overall": {
            "average": average,
            "rating": _LABELS[round(average)],
            "court_ready_blocked": False,
            "scored_rows": len(rows),
            "na_rows": 0,
            "invalid_rows": 0,
        },
        "red_flags": [],
        "citations": [],
        "feedback": {
            "strengths": [],
            "priorities": [],
            "decorum_fixes": [],
            "drill": {
                "prepare": "Write your answer to each agenda topic in one sentence.",
                "practice": (
                    f"Argue again and leave a pause every 60 words. The bench asked "
                    f"{questions_asked} question{'s' if questions_asked != 1 else ''} this time."
                ),
            },
        },
        "delivery": {
            "pace_wpm": wpm,
            "pace_label": "conversational" if pace == 3 else "uneven",
            "longest_stretch_seconds": 0,
            "longest_stretch_words": longest_words,
            "long_stretches": sum(1 for _, text in turns if len(text.split()) > 90),
            "filler_count": fillers,
            "filler_per_100_words": filler_rate,
        },
        "notices": [NOTICE],
    }
