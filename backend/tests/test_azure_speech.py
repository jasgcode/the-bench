import base64
from types import SimpleNamespace

import anyio
import httpx

from domain.hearing.router import speech_token
from services.media_config import STTConfig, TTSConfig
from services.stt_provider import AzureSpeechLiveProvider, LiveSTTProvider
from services.tts_provider import AzureSpeechTTSProvider


def test_azure_tts_builds_escaped_ssml_and_mp3_default(monkeypatch) -> None:
    monkeypatch.setenv("AZURE_SPEECH_RESOURCE_NAME", "example-speech")
    monkeypatch.setenv("AZURE_SPEECH_REGION", "eastus")
    # Assert the built-in default: clear any real .env value another import leaked.
    monkeypatch.delenv("AZURE_SPEECH_TTS_OUTPUT_FORMAT", raising=False)
    provider = AzureSpeechTTSProvider(api_key="secret", voice_default="en-US-Test&Voice")

    assert provider.audio_format == "mp3"
    assert provider._output_format == "audio-24khz-48kbitrate-mono-mp3"
    assert provider._build_ssml("A < B & C", "voice&name") == (
        '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" '
        'xml:lang="en-US"><voice name="voice&amp;name">A &lt; B &amp; C</voice></speak>'
    )


def test_azure_tts_synthesize_returns_base64_audio(monkeypatch) -> None:
    requests = []

    class FakeResponse:
        content = b"mp3-bytes"

        def raise_for_status(self) -> None:
            return None

    class FakeClient:
        def __init__(self, timeout: int) -> None:
            self.timeout = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return None

        async def post(self, url, headers, content):
            requests.append((url, headers, content))
            return FakeResponse()

    import httpx

    monkeypatch.setenv("AZURE_SPEECH_RESOURCE_NAME", "example-speech")
    monkeypatch.setenv("AZURE_SPEECH_REGION", "eastus")
    # Assert the built-in default format: clear any real .env value leaked by import.
    monkeypatch.delenv("AZURE_SPEECH_TTS_OUTPUT_FORMAT", raising=False)
    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)

    provider = AzureSpeechTTSProvider(api_key="secret", voice_default="en-US-TestNeural")
    audio = anyio.run(provider.synthesize, "Hello")

    assert audio == base64.b64encode(b"mp3-bytes").decode("utf-8")
    url, headers, content = requests[0]
    assert url == "https://eastus.tts.speech.microsoft.com/cognitiveservices/v1"
    assert headers["Ocp-Apim-Subscription-Key"] == "secret"
    assert headers["X-Microsoft-OutputFormat"] == "audio-24khz-48kbitrate-mono-mp3"
    assert b"Hello" in content


def test_speech_token_endpoint_returns_browser_token(monkeypatch) -> None:
    requests = []

    class FakeResponse:
        text = "browser-token"

        def raise_for_status(self) -> None:
            return None

    class FakeClient:
        def __init__(self, timeout: int) -> None:
            self.timeout = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return None

        async def post(self, url, headers):
            requests.append((url, headers))
            return FakeResponse()

    monkeypatch.setenv("AZURE_SPEECH_API_KEY", "secret")
    monkeypatch.setenv("AZURE_SPEECH_REGION", "eastus2")
    monkeypatch.setenv("AZURE_SPEECH_STT_LANGUAGE", "en-US")
    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)

    token = anyio.run(speech_token, SimpleNamespace(id="user-test"))

    assert token.token == "browser-token"
    assert token.region == "eastus2"
    assert token.language == "en-US"
    assert token.expires_in_seconds == 540
    assert requests == [
        (
            "https://eastus2.api.cognitive.microsoft.com/sts/v1.0/issueToken",
            {"Ocp-Apim-Subscription-Key": "secret"},
        )
    ]


def test_azure_live_stt_provider_lifecycle(monkeypatch) -> None:
    events = []

    class FakeSession:
        def __init__(self, api_key: str, region: str, language: str) -> None:
            events.append(("init", api_key, region, language))
            self.sent = []

        def start(self) -> None:
            events.append(("start",))

        def send_pcm(self, pcm: bytes) -> None:
            self.sent.append(pcm)
            events.append(("send", pcm))

        def get_transcript(self) -> str:
            return "Objection sustained."

        def stop(self) -> None:
            events.append(("stop",))

    import services.stt_provider as stt_provider

    monkeypatch.setattr(stt_provider, "_AzureSpeechLiveSession", FakeSession)
    provider = AzureSpeechLiveProvider(api_key="secret", region="eastus", language="en-US")

    assert isinstance(provider, LiveSTTProvider)
    assert anyio.run(provider.start_session, "s1") is True
    provider.send_audio("s1", b"pcm")
    assert provider.get_transcript("s1") == "Objection sustained."
    provider.stop_session("s1")
    assert events == [
        ("init", "secret", "eastus", "en-US"),
        ("start",),
        ("send", b"pcm"),
        ("stop",),
    ]


def test_provider_factories_resolve_azure(monkeypatch) -> None:
    import services.media_config as media_config
    import services.stt_provider as stt_provider
    import services.tts_provider as tts_provider

    monkeypatch.setattr(
        media_config,
        "load_stt_config",
        lambda: STTConfig(provider="azure", api_key="secret"),
    )
    monkeypatch.setattr(
        media_config,
        "load_tts_config",
        lambda: TTSConfig(provider="azure", api_key="secret", voice="en-US-TestNeural"),
    )
    stt_provider._azure_speech_singleton = None

    assert isinstance(stt_provider.get_stt_provider(), AzureSpeechLiveProvider)
    assert isinstance(tts_provider.get_tts_provider(), AzureSpeechTTSProvider)
