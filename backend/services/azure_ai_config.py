"""Azure AI endpoint configuration helpers.

These helpers keep endpoint formatting in one place. They do not validate
credentials or call Azure; providers and smoke-test scripts consume them.
"""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class AzureFoundryConfig:
    endpoint: str
    api_key: str
    model: str

    @property
    def chat_completions_url(self) -> str:
        return f"{self.endpoint.rstrip('/')}/openai/v1/chat/completions"


@dataclass(frozen=True)
class AzureDocumentIntelligenceConfig:
    endpoint: str
    api_key: str
    api_version: str = "2024-11-30"
    model_id: str = "prebuilt-read"
    poll_interval_seconds: float = 0.5
    poll_timeout_seconds: float = 60.0

    @property
    def analyze_url(self) -> str:
        return (
            f"{self.endpoint.rstrip('/')}/documentintelligence/documentModels/"
            f"{self.model_id}:analyze"
        )


@dataclass(frozen=True)
class AzureSpeechConfig:
    resource_name: str
    region: str
    api_key: str
    stt_language: str = "en-US"
    tts_voice: str = "en-US-ChristopherNeural"
    tts_output_format: str = "riff-24khz-16bit-mono-pcm"

    @property
    def resource_endpoint(self) -> str:
        return f"https://{self.resource_name}.cognitiveservices.azure.com"

    @property
    def stt_short_audio_url(self) -> str:
        return (
            f"{self.resource_endpoint}/stt/speech/recognition/conversation/"
            f"cognitiveservices/v1?language={self.stt_language}"
        )

    @property
    def issue_token_url(self) -> str:
        return f"{self.resource_endpoint}/sts/v1.0/issueToken"

    @property
    def issue_token_regional_url(self) -> str:
        return f"https://{self.region}.api.cognitive.microsoft.com/sts/v1.0/issueToken"

    @property
    def tts_url(self) -> str:
        return f"https://{self.region}.tts.speech.microsoft.com/cognitiveservices/v1"


def azure_foundry_from_env(tier: str = "large") -> AzureFoundryConfig:
    upper = tier.upper()
    return AzureFoundryConfig(
        endpoint=os.getenv(f"MODEL_{upper}_URL", os.getenv("AZURE_FOUNDRY_ENDPOINT", "")),
        api_key=os.getenv("AZURE_FOUNDRY_API_KEY", os.getenv("OPENAI_API_KEY", "")),
        model=os.getenv(f"MODEL_{upper}", os.getenv("AZURE_FOUNDRY_MODEL", "")),
    )


def azure_document_intelligence_from_env() -> AzureDocumentIntelligenceConfig:
    return AzureDocumentIntelligenceConfig(
        endpoint=os.getenv(
            "AZURE_DOCUMENT_ENDPOINT",
            os.getenv(
                "AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT",
                os.getenv("AZURE_AI_DOCUMENT_INTELLIGENCE_ENDPOINT", ""),
            ),
        ),
        api_key=os.getenv(
            "AZURE_DOCUMENT_API_KEY",
            os.getenv(
                "AZURE_DOCUMENT_INTELLIGENCE_API_KEY",
                os.getenv("AZURE_DOCUMENT_INTELLIGENCE_KEY", ""),
            ),
        ),
        api_version=os.getenv("AZURE_DOCUMENT_INTELLIGENCE_API_VERSION", "2024-11-30"),
        model_id=os.getenv("AZURE_DOCUMENT_INTELLIGENCE_MODEL_ID", "prebuilt-read"),
        poll_interval_seconds=float(
            os.getenv("AZURE_DOCUMENT_INTELLIGENCE_POLL_INTERVAL_SECONDS", "0.5")
        ),
        poll_timeout_seconds=float(
            os.getenv("AZURE_DOCUMENT_INTELLIGENCE_POLL_TIMEOUT_SECONDS", "60.0")
        ),
    )


def azure_speech_from_env() -> AzureSpeechConfig:
    return AzureSpeechConfig(
        resource_name=os.getenv("AZURE_SPEECH_RESOURCE_NAME", ""),
        region=os.getenv("AZURE_SPEECH_REGION", "eastus"),
        api_key=os.getenv("AZURE_SPEECH_API_KEY", ""),
        stt_language=os.getenv("AZURE_SPEECH_STT_LANGUAGE", "en-US"),
        tts_voice=os.getenv("AZURE_SPEECH_TTS_VOICE", "en-US-ChristopherNeural"),
        tts_output_format=os.getenv("AZURE_SPEECH_TTS_OUTPUT_FORMAT", "riff-24khz-16bit-mono-pcm"),
    )
