"""
TTS and STT runtime configuration — persisted to backend/data/{tts,stt}_config.json.

All public functions are synchronous.  REST endpoints must wrap I/O-bound
ones (load_*_config, save_*_config) in anyio.to_thread.run_sync.
"""

from __future__ import annotations

import json
import logging
import os
from dataclasses import asdict, dataclass
from pathlib import Path

logger = logging.getLogger("the-bench.media_config")

_TTS_PATH = Path(__file__).parent.parent / "data" / "tts_config.json"
_STT_PATH = Path(__file__).parent.parent / "data" / "stt_config.json"

_PLACEHOLDER_VALUES = {"", "change-me", "your-key-here", "your-key", "your-speech-key"}


def _truthy_env(name: str, default: str = "true") -> bool:
    return os.getenv(name, default).strip().lower() not in {"0", "false", "off", "no"}


def _valid_secret(value: str) -> bool:
    stripped = (value or "").strip()
    return bool(
        stripped
        and stripped.lower() not in _PLACEHOLDER_VALUES
        and not stripped.startswith("your-")
    )


def _azure_speech_key() -> str:
    return os.getenv("AZURE_SPEECH_API_KEY", "").strip()


def _prefer_azure_speech() -> bool:
    return _truthy_env("HEARING_PREFER_AZURE_SPEECH") and _valid_secret(_azure_speech_key())


# ---------------------------------------------------------------------------
# Dataclasses
# ---------------------------------------------------------------------------


@dataclass
class TTSConfig:
    enabled: bool = True
    provider: str = "azure"
    api_key: str = ""
    base_url: str = ""
    voice: str = "onyx"
    model: str = "tts-1"


@dataclass
class STTConfig:
    provider: str = "azure"
    api_key: str = ""
    base_url: str = ""
    model: str = ""


# ---------------------------------------------------------------------------
# Defaults (populated from env vars so the UI shows sensible starting values)
# ---------------------------------------------------------------------------


def get_default_tts_config() -> TTSConfig:
    default_provider = "azure" if _prefer_azure_speech() else "openai"
    tts_provider = os.getenv("TTS_PROVIDER", default_provider).lower().strip()
    if tts_provider == "groq":
        return TTSConfig(
            enabled=True,
            provider="groq",
            api_key=os.getenv("GROQ_API_KEY", os.getenv("TTS_API_KEY", "")),
            base_url=os.getenv(
                "GROQ_BASE_URL", os.getenv("TTS_BASE_URL", "https://api.groq.com/openai/v1")
            ),
            voice=os.getenv("TTS_VOICE", "austin"),
            model=os.getenv("TTS_MODEL", "canopylabs/orpheus-v1-english"),
        )
    if tts_provider == "azure":
        return TTSConfig(
            enabled=True,
            provider="azure",
            api_key=os.getenv("AZURE_SPEECH_API_KEY", os.getenv("TTS_API_KEY", "")),
            base_url="",
            voice=os.getenv("AZURE_SPEECH_TTS_VOICE", "en-US-ChristopherNeural"),
            model=os.getenv(
                "AZURE_SPEECH_TTS_OUTPUT_FORMAT",
                "audio-24khz-48kbitrate-mono-mp3",
            ),
        )
    return TTSConfig(
        enabled=True,
        provider="openai",
        api_key=os.getenv("TTS_API_KEY", os.getenv("OPENAI_API_KEY", "")),
        base_url=os.getenv("TTS_BASE_URL", os.getenv("OPENAI_BASE_URL", "")),
        voice="onyx",
        model="openai/gpt-audio-mini",
    )


def get_default_stt_config() -> STTConfig:
    return STTConfig(
        provider="azure",
        api_key=os.getenv("AZURE_SPEECH_API_KEY", os.getenv("STT_API_KEY", "")),
        base_url="",
        model="",
    )


# ---------------------------------------------------------------------------
# Load / save
# ---------------------------------------------------------------------------


def load_tts_config() -> TTSConfig:
    try:
        if not _TTS_PATH.exists():
            return get_default_tts_config()
        with _TTS_PATH.open("r", encoding="utf-8") as fh:
            raw = json.load(fh)
        valid = TTSConfig.__dataclass_fields__
        cfg = TTSConfig(**{k: v for k, v in raw.items() if k in valid})
        # Env var wins unless the hearing path can use valid Azure Speech credentials.
        env_provider = os.getenv("TTS_PROVIDER", "").lower().strip()
        if env_provider:
            cfg.provider = env_provider
        if _prefer_azure_speech():
            cfg.provider = "azure"
            cfg.api_key = _azure_speech_key()
            cfg.voice = os.getenv("AZURE_SPEECH_TTS_VOICE", cfg.voice)
            cfg.model = os.getenv("AZURE_SPEECH_TTS_OUTPUT_FORMAT", cfg.model)
        # Normalise fields that may be absent in older config files
        if not (cfg.model or "").strip():
            cfg.model = "tts-1"
        if not (cfg.voice or "").strip():
            cfg.voice = "onyx"
        return cfg
    except Exception as exc:
        logger.warning("Failed to load tts_config.json, using defaults: %s", exc)
        return get_default_tts_config()


def save_tts_config(cfg: TTSConfig) -> None:
    _TTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = _TTS_PATH.with_suffix(".json.tmp")
    with tmp.open("w", encoding="utf-8") as fh:
        json.dump(asdict(cfg), fh, indent=2)
    tmp.replace(_TTS_PATH)
    logger.info("tts_config.json saved to %s", _TTS_PATH)


def load_stt_config() -> STTConfig:
    try:
        if not _STT_PATH.exists():
            return get_default_stt_config()
        with _STT_PATH.open("r", encoding="utf-8") as fh:
            raw = json.load(fh)
        valid = STTConfig.__dataclass_fields__
        cfg = STTConfig(**{k: v for k, v in raw.items() if k in valid})
        cfg.provider = "azure"
        cfg.base_url = ""
        cfg.model = ""
        cfg.api_key = _azure_speech_key() or os.getenv(
            "AZURE_SPEECH_API_KEY", os.getenv("STT_API_KEY", cfg.api_key or "")
        )
        return cfg
    except Exception as exc:
        logger.warning("Failed to load stt_config.json, using defaults: %s", exc)
        return get_default_stt_config()


def save_stt_config(cfg: STTConfig) -> None:
    _STT_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = _STT_PATH.with_suffix(".json.tmp")
    with tmp.open("w", encoding="utf-8") as fh:
        json.dump(asdict(cfg), fh, indent=2)
    tmp.replace(_STT_PATH)
    logger.info("stt_config.json saved to %s", _STT_PATH)


def config_to_dict(cfg) -> dict:
    return asdict(cfg)
