"""STT providers for cloud-backed hearing transcription.

Runtime config from media_config.py takes priority over env vars.
"""

import contextlib
import logging
import os
import queue as sync_queue
import re
from abc import ABC, abstractmethod
from typing import Protocol, runtime_checkable

logger = logging.getLogger("the-bench.stt")

# Phrases the model emits when it can't/won't transcribe (empty/silent audio)
_REFUSAL_PHRASES = (
    "i don't have the capability",
    "i'm unable to",
    "i cannot",
    "i can't",
    "no audio",
    "no speech",
    "unable to listen",
    "unable to transcribe",
    "cannot process audio",
    "cannot listen",
    "there is no audio",
    "there's no audio",
)

# Whisper hallucinations: short phantom phrases the model emits on silence/noise
_HALLUCINATION_PHRASES = {
    "thank you",
    "thank you.",
    "thanks.",
    "thanks for watching",
    "thanks for watching.",
    "thank you for watching",
    "thank you for watching.",
    "thanks for listening",
    "thanks for listening.",
    "bye.",
    "bye",
    "goodbye.",
    "you",
    "you.",
    "the end.",
    "the end",
    "subtitles by",
    "subtitles",
    "subtitle",
    "please subscribe",
    "like and subscribe",
    "see you next time",
    "see you next time.",
}

_NON_LATIN_RE = re.compile(r"[^\x00-\x7F]{3,}")


def _is_refusal(text: str) -> bool:
    t = text.lower()
    return any(p in t for p in _REFUSAL_PHRASES)


def _is_hallucination(text: str) -> bool:
    """Detect common Whisper hallucinations (short phantoms, non-Latin gibberish)."""
    t = text.strip()
    if not t:
        return True
    if t.lower().rstrip(".!?, ") in _HALLUCINATION_PHRASES or t.lower() in _HALLUCINATION_PHRASES:
        return True
    # Blocks of non-Latin characters (Korean, Chinese, etc.) in an English-only context
    if _NON_LATIN_RE.search(t) and len(t) < 60:
        return True
    # Single repeated word/char (e.g. "you you you you")
    words = t.lower().split()
    return len(words) >= 3 and len(set(words)) == 1


class STTProvider(ABC):
    """Base class for STT providers."""

    @abstractmethod
    async def transcribe(self, audio_data: bytes, format: str = "webm") -> str:
        """Transcribe audio data to text."""
        pass


@runtime_checkable
class LiveSTTProvider(Protocol):
    """STT provider with a persistent live-recognition session."""

    async def start_session(self, session_id: str) -> bool:
        """Start a live transcription session."""
        ...

    def send_audio(self, session_id: str, pcm_bytes: bytes) -> None:
        """Send raw 16 kHz mono PCM16 bytes to the session."""
        ...

    def get_transcript(self, session_id: str) -> str | None:
        """Return the next final transcript, if one is ready."""
        ...

    def stop_session(self, session_id: str) -> None:
        """Stop and remove a live transcription session."""
        ...


class _AzureSpeechLiveSession:
    """One Azure Speech SDK continuous-recognition session."""

    _SAMPLE_RATE = 16000
    _BITS_PER_SAMPLE = 16
    _CHANNELS = 1

    def __init__(self, api_key: str, region: str, language: str) -> None:
        self._api_key = api_key
        self._region = region
        self._language = language
        self._tx_q: sync_queue.Queue[str] = sync_queue.Queue()
        self._started = False
        self._stream = None
        self._recognizer = None

    def start(self) -> None:
        import azure.cognitiveservices.speech as speechsdk

        stream_format = speechsdk.audio.AudioStreamFormat(
            samples_per_second=self._SAMPLE_RATE,
            bits_per_sample=self._BITS_PER_SAMPLE,
            channels=self._CHANNELS,
        )
        self._stream = speechsdk.audio.PushAudioInputStream(stream_format=stream_format)
        audio_config = speechsdk.audio.AudioConfig(stream=self._stream)
        speech_config = speechsdk.SpeechConfig(subscription=self._api_key, region=self._region)
        speech_config.speech_recognition_language = self._language
        self._recognizer = speechsdk.SpeechRecognizer(
            speech_config=speech_config,
            audio_config=audio_config,
        )

        def _recognized(evt) -> None:
            text = getattr(getattr(evt, "result", None), "text", "") or ""
            text = text.strip()
            if text:
                self._tx_q.put_nowait(text)

        def _canceled(evt) -> None:
            details = getattr(evt, "error_details", None) or getattr(evt, "reason", "")
            logger.warning("[AzureSpeech] Recognition canceled: %s", details)

        self._recognizer.recognized.connect(_recognized)
        self._recognizer.canceled.connect(_canceled)
        self._recognizer.start_continuous_recognition_async().get()
        self._started = True

    def send_pcm(self, pcm: bytes) -> None:
        if self._started and self._stream and pcm:
            self._stream.write(pcm)

    def get_transcript(self) -> str | None:
        try:
            return self._tx_q.get_nowait()
        except sync_queue.Empty:
            return None

    def stop(self) -> None:
        if self._stream:
            with contextlib.suppress(Exception):
                self._stream.close()
        if self._recognizer and self._started:
            with contextlib.suppress(Exception):
                self._recognizer.stop_continuous_recognition_async().get()
        self._started = False


class AzureSpeechLiveProvider(STTProvider):
    """Azure AI Speech continuous STT using the Python Speech SDK.

    Audio sent to send_audio must be raw signed 16-bit little-endian PCM,
    mono, at 16 kHz. This matches the live-provider contract already used by
    the hearing WebSocket path.
    """

    def __init__(
        self,
        api_key: str | None = None,
        region: str | None = None,
        language: str | None = None,
    ) -> None:
        from services.azure_ai_config import azure_speech_from_env

        cfg = azure_speech_from_env()
        self._api_key = (api_key or "").strip() or cfg.api_key
        self._region = (region or "").strip() or cfg.region
        self._language = (language or "").strip() or cfg.stt_language
        self._sessions: dict[str, _AzureSpeechLiveSession] = {}
        if not self._api_key:
            logger.warning("[AzureSpeech] AZURE_SPEECH_API_KEY not set.")

    async def start_session(self, session_id: str) -> bool:
        if session_id in self._sessions:
            logger.warning("[AzureSpeech] Session %s already running - skipping", session_id)
            return True
        if not self._api_key or not self._region:
            logger.error("[AzureSpeech] Missing API key or region; STT unavailable")
            return False

        sess = _AzureSpeechLiveSession(self._api_key, self._region, self._language)
        try:
            sess.start()
        except ImportError:
            logger.error(
                "[AzureSpeech] azure-cognitiveservices-speech is not installed. "
                "Run: uv add azure-cognitiveservices-speech"
            )
            return False
        except Exception as exc:
            logger.error("[AzureSpeech] Failed to start session %s: %s", session_id, exc)
            return False
        self._sessions[session_id] = sess
        logger.info("[AzureSpeech] Session %s started", session_id)
        return True

    def send_audio(self, session_id: str, pcm_bytes: bytes) -> None:
        sess = self._sessions.get(session_id)
        if sess:
            sess.send_pcm(pcm_bytes)

    def get_transcript(self, session_id: str) -> str | None:
        sess = self._sessions.get(session_id)
        return sess.get_transcript() if sess else None

    def stop_session(self, session_id: str) -> None:
        sess = self._sessions.pop(session_id, None)
        if sess:
            sess.stop()
            logger.info("[AzureSpeech] Session %s stopped", session_id)

    async def transcribe(self, audio_data: bytes, format: str = "webm") -> str:
        """Azure Speech SDK live mode does not use chunk transcription."""
        del audio_data, format
        return ""


_azure_speech_singleton: "AzureSpeechLiveProvider | None" = None


def get_stt_provider(provider_name: str | None = None) -> STTProvider:
    """Return the Azure Speech STT provider.

    Browser Azure Speech is the primary live STT path. This backend provider is
    retained only for websocket clients that still send PCM audio. Model-based
    Python transcription providers are intentionally out of scope.
    """
    del provider_name
    global _azure_speech_singleton
    try:
        from services.media_config import load_stt_config

        cfg = load_stt_config()
        api_key = cfg.api_key or None
    except Exception as exc:
        logger.warning("Could not load STT runtime config (%s), using env-var defaults", exc)
        api_key = os.getenv("AZURE_SPEECH_API_KEY", os.getenv("STT_API_KEY", "")) or None

    if _azure_speech_singleton is None:
        _azure_speech_singleton = AzureSpeechLiveProvider(api_key=api_key)
    return _azure_speech_singleton
