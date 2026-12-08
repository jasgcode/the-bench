"""List the ElevenLabs voices your key can use, ready to paste into the catalog.

The bench's optional voices live in ``backend/config/bench_voices.toml``. This
prints each voice on your ElevenLabs account as a ``[[voices]]`` entry so you
can copy the ones you want and rewrite the name and description for students.
Run from the repo root:

    uv run --project backend python tools/list_elevenlabs_voices.py

It reads ``ELEVENLABS_API_KEY`` from the environment or the repo-root ``.env``,
makes one read-only request to ElevenLabs, and writes nothing. The key is never
printed.

Not yet run against the live API: the request and the field names follow the
ElevenLabs "list voices" reference as read on 2026-11-20. If the shape has
changed, the script says what it received instead of guessing.
"""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path

import httpx

VOICES_URL = "https://api.elevenlabs.io/v2/voices"


def _load_key() -> str:
    try:
        from dotenv import load_dotenv

        load_dotenv(Path(__file__).resolve().parent.parent / ".env", override=False)
    except ImportError:
        pass
    return os.getenv("ELEVENLABS_API_KEY", "").strip()


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:64] or "voice"


def _quoted(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def main() -> int:
    key = _load_key()
    if not key:
        print("ELEVENLABS_API_KEY is not set (environment or repo-root .env).", file=sys.stderr)
        return 2
    try:
        response = httpx.get(
            VOICES_URL, headers={"xi-api-key": key}, params={"page_size": 100}, timeout=20
        )
    except httpx.HTTPError as exc:
        print(f"Could not reach ElevenLabs ({type(exc).__name__}).", file=sys.stderr)
        return 1
    if response.status_code != 200:
        print(f"ElevenLabs answered {response.status_code}. Check the key.", file=sys.stderr)
        return 1
    body = response.json()
    voices = body.get("voices") if isinstance(body, dict) else None
    if not isinstance(voices, list):
        keys = sorted(body) if isinstance(body, dict) else type(body).__name__
        print(f"Unexpected response shape. Top-level keys: {keys}", file=sys.stderr)
        return 1
    if not voices:
        print("This key has no voices. Add some to your ElevenLabs account first.")
        return 0

    print(f"# {len(voices)} voices. Paste the ones you want into")
    print("# backend/config/bench_voices.toml and edit the name and description.\n")
    for voice in voices:
        if not isinstance(voice, dict) or not voice.get("voice_id"):
            continue
        name = str(voice.get("name") or "Unnamed voice")
        labels = voice.get("labels") if isinstance(voice.get("labels"), dict) else {}
        hint = ", ".join(str(value) for value in labels.values() if value)
        description = str(voice.get("description") or hint or "Describe this voice.")
        print("[[voices]]")
        print(f"id = {_quoted(_slug(name))}")
        print(f"name = {_quoted(name[:60])}")
        print(f"description = {_quoted(' '.join(description.split())[:200])}")
        print(f"voice_id = {_quoted(str(voice['voice_id']))}")
        print()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
