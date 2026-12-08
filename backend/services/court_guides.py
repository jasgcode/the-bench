"""The court-by-court guide: how counsel addresses each court.

``config/court_guides.toml`` is the shipped draft every user starts from;
``services/court_guide_overrides.py`` keeps each user's own versions. This
module turns the file into frozen objects and refuses one it cannot use,
naming the bad entry. An engine may score against the guide a hearing was
started with; the guide itself is open.
"""

from __future__ import annotations

import re
import tomllib
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal, cast

COURT_GUIDES_PATH = Path(__file__).resolve().parent.parent / "config" / "court_guides.toml"

_KEY = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")

Introduce = Literal["do_not", "required", "customary"]
# Where a court's guide came from: the shipped TOML, a user's edit of a shipped
# court, or a court the user added (services/court_guide_overrides.py).
CourtOrigin = Literal["default", "customized", "custom"]
_INTRODUCE: frozenset[str] = frozenset({"do_not", "required", "customary"})


@dataclass(frozen=True, slots=True)
class CourtGuide:
    id: str
    name: str
    draft: bool
    reviewed_by: str
    introduce: Introduce
    salutation: str
    introduction: str
    rebuttal: str
    bench_title: str
    presiding: str
    avoid: tuple[str, ...]
    clock: str
    rebuttal_conduct: str
    sources: tuple[str, ...]
    # Shared across courts; how code spots an introduction (see the TOML).
    introduction_patterns: tuple[re.Pattern[str], ...] = ()
    origin: CourtOrigin = "default"
    # When the user last saved their version; empty for the shipped guide.
    updated_at: str = ""

    def introduces(self, text: str) -> bool:
        return any(pattern.search(text) for pattern in self.introduction_patterns)


@dataclass(frozen=True, slots=True)
class CourtGuides:
    version: int
    default: str
    courts: tuple[CourtGuide, ...]

    def get(self, court_id: str | None) -> CourtGuide:
        """The guide for *court_id*, or the default court for an unknown id."""
        found = next((court for court in self.courts if court.id == court_id), None)
        if found is not None:
            return found
        return next(court for court in self.courts if court.id == self.default)


def _text(raw: dict[str, Any], key: str, where: str, *, required: bool = True) -> str:
    value = raw.get(key, "")
    if not isinstance(value, str):
        raise ValueError(f"{where}: {key} must be text")
    value = value.strip()
    if required and not value:
        raise ValueError(f"{where}: {key} is required")
    return value


def _table_list(raw: dict[str, Any], key: str, where: str) -> list[dict[str, Any]]:
    value = raw.get(key)
    if not isinstance(value, list) or not value:
        raise ValueError(f"{where}: needs at least one [[{key}]]")
    if not all(isinstance(entry, dict) for entry in value):
        raise ValueError(f"{where}: every [[{key}]] must be a table")
    return cast("list[dict[str, Any]]", value)


def _text_list(raw: dict[str, Any], key: str, where: str) -> tuple[str, ...]:
    value = raw.get(key, [])
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise ValueError(f"{where}: {key} must be a list of text")
    return tuple(item.strip() for item in value if item.strip())


def _int(raw: dict[str, Any], key: str, default: int) -> int:
    value = raw.get(key, default)
    return value if isinstance(value, int) and not isinstance(value, bool) else default


def parse_court_guides(data: dict[str, Any]) -> CourtGuides:
    """Validate a decoded court guide file. Raises ``ValueError`` naming the bad entry."""
    courts: list[CourtGuide] = []
    seen: set[str] = set()
    patterns: list[re.Pattern[str]] = []
    for raw in _text_list(data, "introduction_patterns", "court guides"):
        try:
            patterns.append(re.compile(raw, re.IGNORECASE))
        except re.error as exc:
            raise ValueError(f"court guides: bad introduction pattern {raw!r}: {exc}") from exc
    for index, entry in enumerate(_table_list(data, "court", "court guides")):
        court_id = entry.get("id")
        if not isinstance(court_id, str) or not _KEY.match(court_id):
            raise ValueError(f"court {index + 1}: id must be lowercase words joined by _")
        where = f"court {court_id!r}"
        if court_id in seen:
            raise ValueError(f"{where}: duplicate id")
        seen.add(court_id)
        introduce = entry.get("introduce")
        if introduce not in _INTRODUCE:
            raise ValueError(f"{where}: introduce must be do_not, required, or customary")
        courts.append(
            CourtGuide(
                id=court_id,
                name=_text(entry, "name", where),
                # Anything but an explicit false stays a draft.
                draft=entry.get("draft", True) is not False,
                reviewed_by=_text(entry, "reviewed_by", where, required=False),
                introduce=cast("Introduce", introduce),
                salutation=_text(entry, "salutation", where),
                introduction=_text(entry, "introduction", where),
                rebuttal=_text(entry, "rebuttal", where),
                bench_title=_text(entry, "bench_title", where),
                presiding=_text(entry, "presiding", where),
                avoid=_text_list(entry, "avoid", where),
                clock=_text(entry, "clock", where),
                rebuttal_conduct=_text(entry, "rebuttal_conduct", where, required=False),
                sources=_text_list(entry, "sources", where),
                introduction_patterns=tuple(patterns),
            )
        )
    default = data.get("default")
    if default not in seen:
        raise ValueError(f"court guides: default {default!r} is not a court id")
    return CourtGuides(
        version=_int(data, "version", 1), default=cast("str", default), courts=tuple(courts)
    )


def load_court_guides_file(path: Path) -> CourtGuides:
    with path.open("rb") as handle:
        return parse_court_guides(tomllib.load(handle))


@lru_cache(maxsize=1)
def default_court_guides() -> CourtGuides:
    """The shipped court guides, parsed once per process. Raises on a malformed file."""
    return load_court_guides_file(COURT_GUIDES_PATH)
