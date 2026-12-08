"""Read a brief with string rules: a title, point headings, cited cases.

No model, so no judgement. The demo engine uses these to fill the review
panel and to build an agenda that at least names the brief's own points.
"""

from __future__ import annotations

import re

_CASE = re.compile(
    r"\b([A-Z][A-Za-z.'&\- ]{1,60}? v\. [A-Z][A-Za-z.'&\- ]{1,60}?),? \d+ [A-Z][\w. ]{0,20} \d+"
)
_HEADING = re.compile(
    r"^\s*(?:(?:[IVXL]+|[A-H]|\d{1,2})[.)]\s+)(?P<text>[A-Z].{8,160})$"  # "I. The court erred"
    r"|^(?P<caps>[A-Z][A-Z ,;:'\-]{12,120})$"  # ALL-CAPS HEADING
)
_CAPTIONS = ("BRIEF FOR", "REPLY BRIEF", "BRIEF OF", "IN THE ")
_SIGNAL = re.compile(
    r"^(?:see also|see, e\.g\.,|see|but see|cf\.|accord|e\.g\.,)\s+", re.IGNORECASE
)
_SENTENCE_END = re.compile(r"(?<=[a-z]{2})\.\s+(?=[A-Z])")  # "it. See" yes; "v. Doe", "Co. " no
_SENTENCE = re.compile(r"(?<=[.!?])\s+")
_BOILERPLATE = {
    "TABLE OF CONTENTS",
    "TABLE OF AUTHORITIES",
    "STATEMENT OF THE CASE",
    "SUMMARY OF ARGUMENT",
    "SUMMARY OF THE ARGUMENT",
    "CONCLUSION",
    "ARGUMENT",
    "QUESTION PRESENTED",
    "QUESTIONS PRESENTED",
    "STATEMENT OF FACTS",
    "CERTIFICATE OF SERVICE",
    "CERTIFICATE OF COMPLIANCE",
    "INTRODUCTION",
    "JURISDICTIONAL STATEMENT",
    "STANDARD OF REVIEW",
}


def lines(text: str) -> list[str]:
    return [line.strip() for line in text.splitlines() if line.strip()]


def title(text: str) -> str:
    """The first line that reads like a caption, or a generic title."""
    for line in lines(text)[:40]:
        if " v. " in line or " v " in line:
            return line[:120]
    first = next(iter(lines(text)), "")
    return first[:120] or "Untitled brief"


def headings(text: str, limit: int = 8) -> list[str]:
    """Point headings, in order, without the brief's standard section titles."""
    found: list[str] = []
    for line in lines(text):
        match = _HEADING.match(line)
        if not match:
            continue
        heading = (match.group("text") or match.group("caps") or "").strip().rstrip(".")
        upper = heading.upper()
        if upper in _BOILERPLATE or upper.startswith(_CAPTIONS) or heading in found:
            continue
        found.append(heading[:160])
        if len(found) >= limit:
            break
    return found


def cited_cases(text: str, limit: int = 12) -> list[str]:
    seen: list[str] = []
    for match in _CASE.finditer(text):
        # The party pattern can reach back into the sentence before the cite.
        tail = _SENTENCE_END.split(" ".join(match.group(1).split()))[-1]
        case = _SIGNAL.sub("", tail)
        if case not in seen:
            seen.append(case)
        if len(seen) >= limit:
            break
    return seen


def summary(text: str, sentences: int = 3) -> str:
    """The first few full sentences after the caption."""
    body = " ".join(lines(text)[3:60])
    parts = [p for p in _SENTENCE.split(body) if len(p.split()) >= 6]
    return " ".join(parts[:sentences])[:900]
