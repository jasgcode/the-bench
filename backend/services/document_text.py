"""Text extraction from uploaded briefs.

Azure AI Document Intelligence when it is configured; a local extractor
(pypdf for PDF, the DOCX XML for Word) otherwise, so the app runs with no
cloud account. Analysis of the extracted text is the engine's job, not this
module's.
"""

from __future__ import annotations

import io
import logging
import time
import zipfile
from dataclasses import dataclass
from xml.etree import ElementTree

import anyio
import httpx
from anyio import to_thread

from services.azure_ai_config import (
    AzureDocumentIntelligenceConfig,
    azure_document_intelligence_from_env,
)

logger = logging.getLogger("the-bench.document_intelligence")


class DocumentIntelligenceError(RuntimeError):
    """Raised when Azure Document Intelligence cannot analyze a document."""


@dataclass(frozen=True)
class DocumentExtractionResult:
    text: str
    model_id: str
    pages: int


class AzureDocumentIntelligenceProvider:
    """Small REST adapter for Azure AI Document Intelligence prebuilt models."""

    def __init__(self, config: AzureDocumentIntelligenceConfig | None = None) -> None:
        self._config = config or azure_document_intelligence_from_env()

    async def extract_text(
        self,
        document: bytes,
        content_type: str = "application/pdf",
    ) -> DocumentExtractionResult:
        if not document:
            raise DocumentIntelligenceError("document bytes must not be empty")
        if not self._config.endpoint or not self._config.api_key:
            raise DocumentIntelligenceError(
                "Azure Document Intelligence endpoint and API key must be configured"
            )

        async with httpx.AsyncClient(timeout=30) as client:
            operation_url = await self._start_analysis(client, document, content_type)
            raw = await self._poll_result(client, operation_url)
        analyze_result = raw.get("analyzeResult") or {}
        text = (analyze_result.get("content") or "").strip()
        pages = analyze_result.get("pages") or []
        if not text:
            logger.warning("Document Intelligence returned no content")
        return DocumentExtractionResult(
            text=text,
            model_id=self._config.model_id,
            pages=len(pages) if isinstance(pages, list) else 0,
        )

    async def _start_analysis(
        self,
        client: httpx.AsyncClient,
        document: bytes,
        content_type: str,
    ) -> str:
        params = {"api-version": self._config.api_version}
        headers = {
            "Ocp-Apim-Subscription-Key": self._config.api_key,
            "Content-Type": content_type or "application/octet-stream",
        }
        try:
            response = await client.post(
                self._config.analyze_url,
                params=params,
                headers=headers,
                content=document,
            )
            response.raise_for_status()
        except httpx.HTTPStatusError as exc:
            raise DocumentIntelligenceError(_describe_http_error(exc)) from exc
        except httpx.HTTPError as exc:
            raise DocumentIntelligenceError(
                f"Document Intelligence could not be reached: {type(exc).__name__}"
            ) from exc
        operation_url = response.headers.get("operation-location") or response.headers.get(
            "Operation-Location"
        )
        if not operation_url:
            raise DocumentIntelligenceError(
                "Document Intelligence response did not include an Operation-Location header"
            )
        return operation_url

    async def _poll_result(self, client: httpx.AsyncClient, operation_url: str) -> dict:
        deadline = time.monotonic() + self._config.poll_timeout_seconds
        headers = {"Ocp-Apim-Subscription-Key": self._config.api_key}
        params = {"api-version": self._config.api_version}

        while True:
            try:
                response = await client.get(operation_url, params=params, headers=headers)
                response.raise_for_status()
            except httpx.HTTPStatusError as exc:
                raise DocumentIntelligenceError(_describe_http_error(exc)) from exc
            except httpx.HTTPError as exc:
                raise DocumentIntelligenceError(
                    f"Document Intelligence could not be reached: {type(exc).__name__}"
                ) from exc
            payload = response.json()
            status = str(payload.get("status", "")).lower()
            if status == "succeeded":
                return payload
            if status == "failed":
                raise DocumentIntelligenceError(f"Document Intelligence analysis failed: {payload}")
            if time.monotonic() >= deadline:
                raise DocumentIntelligenceError("Document Intelligence analysis timed out")
            await anyio.sleep(self._config.poll_interval_seconds)


def _describe_http_error(exc: httpx.HTTPStatusError) -> str:
    """Turn an Azure error response into something counsel can act on.

    Document Intelligence puts the useful sentence in `error.innererror.message`
    ("The file is corrupted or format is unsupported"), which is the difference
    between a user re-exporting their PDF and a user filing a bug. Falls back to
    the status code when the body is not the documented shape — this runs on an
    error path and must not raise one of its own.
    """
    status = exc.response.status_code
    detail = ""
    try:
        body = exc.response.json()
        error = body.get("error") if isinstance(body, dict) else None
        if isinstance(error, dict):
            inner = error.get("innererror")
            if isinstance(inner, dict) and inner.get("message"):
                detail = str(inner["message"])
            elif error.get("message"):
                detail = str(error["message"])
    except (ValueError, AttributeError, TypeError):
        detail = ""
    if detail:
        return f"Document Intelligence rejected the document ({status}): {detail}"
    return f"Document Intelligence returned HTTP {status}"


class LocalDocumentTextProvider:
    """Extract text on this machine. Good enough for typed briefs; no OCR."""

    async def extract_text(
        self,
        document: bytes,
        content_type: str = "application/pdf",
    ) -> DocumentExtractionResult:
        if not document:
            raise DocumentIntelligenceError("document bytes must not be empty")
        return await to_thread.run_sync(_extract_locally, document, content_type)


def _extract_locally(document: bytes, content_type: str) -> DocumentExtractionResult:
    if content_type == "application/pdf":
        from pypdf import PdfReader
        from pypdf.errors import PdfReadError

        try:
            reader = PdfReader(io.BytesIO(document))
            pages = [page.extract_text() or "" for page in reader.pages]
        except (PdfReadError, ValueError) as exc:
            raise DocumentIntelligenceError(f"The PDF could not be read: {exc}") from exc
        return DocumentExtractionResult(
            text="\n\n".join(p.strip() for p in pages if p.strip()),
            model_id="local-pypdf",
            pages=len(pages),
        )
    if content_type.endswith("wordprocessingml.document"):
        try:
            with zipfile.ZipFile(io.BytesIO(document)) as archive:
                xml = archive.read("word/document.xml")
        except (zipfile.BadZipFile, KeyError) as exc:
            raise DocumentIntelligenceError("The DOCX file could not be read") from exc
        root = ElementTree.fromstring(xml)
        paragraphs = [
            "".join(node.text or "" for node in para.iter(f"{_W}t")) for para in root.iter(f"{_W}p")
        ]
        return DocumentExtractionResult(
            text="\n".join(p for p in paragraphs if p.strip()),
            model_id="local-docx",
            pages=1,
        )
    raise DocumentIntelligenceError(
        "Local extraction reads PDF and DOCX only; configure Azure Document Intelligence "
        "for legacy .doc files"
    )


_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def get_document_text_provider() -> AzureDocumentIntelligenceProvider | LocalDocumentTextProvider:
    """Azure when configured, the local extractor otherwise."""
    config = azure_document_intelligence_from_env()
    if config.endpoint and config.api_key:
        return AzureDocumentIntelligenceProvider(config)
    return LocalDocumentTextProvider()
