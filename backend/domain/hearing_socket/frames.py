"""Client frames on the hearing socket: parse once, bound every field we read.

The transport checks size and shape here. What a field means is the
engine's business (``Engine.validate_hearing_config``).
"""

from __future__ import annotations

import base64
import binascii
import json
import re
from dataclasses import dataclass
from typing import Any, cast

MAX_FRAME_BYTES = 1_000_000
MAX_TRANSCRIPT_CHARS = 20_000
MAX_BRIEF_CHARS = 200_000
MAX_AGENTS = 12
MAX_AGENT_CONFIG_CHARS = 30_000
MAX_AUDIO_BASE64_CHARS = 700_000
MAX_AGENDA_ITEMS = 50
SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")

MESSAGE_TYPES = frozenset(
    {
        "config",
        "browser_transcript",
        "audio",
        "phase_change",
        "set_agenda",
        "update_agents",
        "end_hearing",
    }
)
PHASES = frozenset({"SETUP", "READY", "RECORDING", "PAUSED", "ENDED"})
BRIEF_SIDES = frozenset({"appellant", "appellee"})


@dataclass(frozen=True)
class ClientFrame:
    type: str
    data: dict[str, Any]
    audio: bytes = b""


def _bounded_text(value: object, limit: int, what: str) -> None:
    if not isinstance(value, str) or len(value) > limit:
        raise ValueError(f"{what} is invalid or too long")


def _check_agents(data: dict[str, Any]) -> None:
    agents = data.get("agents", [])
    if not isinstance(agents, list) or len(agents) > MAX_AGENTS:
        raise ValueError(f"agents may not exceed {MAX_AGENTS}")
    if not all(isinstance(agent, dict) for agent in agents):
        raise ValueError("agents must be objects")
    if len(json.dumps(agents, ensure_ascii=False)) > MAX_AGENT_CONFIG_CHARS:
        raise ValueError("agent configuration is too long")


def _check_briefs(container: object, where: str) -> None:
    if container is None:
        return
    if not isinstance(container, dict):
        raise ValueError(f"{where} must be an object")
    for key, brief in container.items():
        if brief is None:
            continue
        if not isinstance(brief, dict):
            raise ValueError(f"{where}.{key} must be an object")
        text = cast("dict[str, Any]", brief).get("text", "")
        _bounded_text(text, MAX_BRIEF_CHARS, f"{where}.{key}.text")


def parse_client_frame(text: str) -> ClientFrame:
    """Validate one text frame. Raises ``ValueError``; the route closes with 1008."""
    if len(text.encode("utf-8")) > MAX_FRAME_BYTES:
        raise ValueError("frame exceeds the 1 MB limit")
    try:
        message = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValueError("frame must be valid JSON") from exc
    if not isinstance(message, dict):
        raise ValueError("frame must be an object")
    kind = message.get("type")
    data = message.get("data", {})
    if kind not in MESSAGE_TYPES or not isinstance(data, dict):
        raise ValueError("frame type or data is invalid")

    audio = b""
    if kind in {"config", "update_agents"}:
        _check_agents(data)
    if kind == "config":
        for field in ("brief_summary", "opposing_brief", "panel_instructions"):
            _bounded_text(data.get(field, ""), MAX_BRIEF_CHARS, field)
        briefs = data.get("briefs")
        if isinstance(briefs, dict) and not set(briefs) <= BRIEF_SIDES:
            raise ValueError("briefs side is invalid")
        _check_briefs(briefs, "briefs")
    elif kind == "end_hearing":
        _check_briefs({k: data.get(k) for k in ("student_brief", "opposing_brief")}, "end_hearing")
    elif kind == "browser_transcript":
        _bounded_text(data.get("text", ""), MAX_TRANSCRIPT_CHARS, "transcript")
    elif kind == "phase_change":
        if data.get("phase") not in PHASES:
            raise ValueError("phase is invalid")
    elif kind == "audio":
        encoded = data.get("audio", "")
        _bounded_text(encoded, MAX_AUDIO_BASE64_CHARS, "audio")
        try:
            audio = base64.b64decode(encoded, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("audio must be valid base64") from exc
    elif kind == "set_agenda":
        items = data.get("agenda_items", [])
        if not isinstance(items, list) or len(items) > MAX_AGENDA_ITEMS:
            raise ValueError(f"agenda may not exceed {MAX_AGENDA_ITEMS} items")
        for item in items:
            topics = item.get("topics", []) if isinstance(item, dict) else None
            if not isinstance(topics, list) or len(topics) > MAX_AGENDA_ITEMS:
                raise ValueError("agenda topics are invalid")
    return ClientFrame(kind, data, audio)


_NOISE_RE = re.compile(
    r"^\s*[\.\,\!\?\;\:\-\…]+\s*$"  # bare punctuation
    r"|^\s*\[.*?\]\s*$"  # bracketed noise: "[silence]", "[Music]"
    r"|^\s*\(.*?\)\s*$"  # parenthesised noise: "(inaudible)"
    r"|^\s*(?:uh+|um+|hmm+|mm+)\s*\.?\s*$",  # filler only
    re.IGNORECASE,
)


def is_transcription_noise(text: str) -> bool:
    """True for empty or noise-only transcripts a recogniser emits during silence."""
    return not text.strip() or bool(_NOISE_RE.match(text))
