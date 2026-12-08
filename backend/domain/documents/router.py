"""Briefs: extract the text here, then hand it to the engine to read."""

from __future__ import annotations

import base64
import binascii
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from domain.auth.dependency import AuthenticatedUser, get_approved_user
from engine import EngineError, EngineUnavailableError, get_engine
from services.document_text import DocumentIntelligenceError, get_document_text_provider
from services.rate_limits import enforce_rate_limit
from services.usage_quota import enforce_usage_quota

router = APIRouter(prefix="/api/documents", tags=["documents"])

MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
MAX_DOCUMENT_BASE64_CHARS = 13_981_016
# Extracted text of counsel's own brief. Generous: the engine clips what it reads.
MAX_SOURCE_BRIEF_CHARS = 200_000
MIN_SOURCE_BRIEF_CHARS = 200
_DOCUMENT_TYPES: dict[str, tuple[str, bytes]] = {
    "application/pdf": (".pdf", b"%PDF-"),
    "application/msword": (".doc", bytes.fromhex("D0CF11E0A1B11AE1")),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": (
        ".docx",
        b"PK\x03\x04",
    ),
}


class DocumentAnalyzeRequest(BaseModel):
    filename: str = Field(default="document.pdf", min_length=1, max_length=255)
    content_type: str = "application/pdf"
    content_base64: str = Field(min_length=1, max_length=MAX_DOCUMENT_BASE64_CHARS)
    prompt: str | None = Field(default=None, max_length=2_000)


class DocumentAnalyzeResponse(BaseModel):
    filename: str
    content_type: str
    extracted_text: str
    suggested_title: str
    model_output: str
    model: str
    pages: int
    structured_brief: dict[str, list[str] | str] | None = None


class OpposingBriefRequest(BaseModel):
    source_text: str = Field(min_length=MIN_SOURCE_BRIEF_CHARS, max_length=MAX_SOURCE_BRIEF_CHARS)
    user_role: Literal["appellant", "appellee"]

    @field_validator("source_text")
    @classmethod
    def _require_substance(cls, value: str) -> str:
        if len(value.strip()) < MIN_SOURCE_BRIEF_CHARS:
            raise ValueError("Counsel's brief is too short to answer")
        return value


class OpposingBriefResponse(BaseModel):
    """An AI-written brief, shaped so the client can seat it like an uploaded one."""

    ai_generated: Literal[True] = True
    side: Literal["appellant", "appellee"]
    filename: str
    brief_text: str
    suggested_title: str
    model_output: str
    model: str
    pages: int
    structured_brief: dict[str, list[str] | str] | None = None
    source_truncated: bool
    draft_truncated: bool


def _decode_and_validate_document(request: DocumentAnalyzeRequest) -> bytes:
    expected = _DOCUMENT_TYPES.get(request.content_type)
    if expected is None:
        raise HTTPException(status_code=422, detail="Unsupported document content type")
    expected_extension, signature = expected
    if Path(request.filename).suffix.lower() != expected_extension:
        raise HTTPException(
            status_code=422,
            detail="Filename extension does not match document content type",
        )
    try:
        document = base64.b64decode(request.content_base64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=422, detail="content_base64 must be valid base64") from exc
    if len(document) > MAX_DOCUMENT_BYTES:
        raise HTTPException(status_code=413, detail="Document exceeds the 10 MiB limit")
    if not document.startswith(signature):
        raise HTTPException(
            status_code=422,
            detail="Document signature does not match its declared content type",
        )
    return document


def _engine_failure(exc: EngineError) -> HTTPException:
    status = 503 if isinstance(exc, EngineUnavailableError) else 502
    return HTTPException(status_code=status, detail=str(exc))


@router.post("/analyze")
async def analyze_document(
    request: DocumentAnalyzeRequest,
    user: AuthenticatedUser = Depends(get_approved_user),  # noqa: B008
) -> DocumentAnalyzeResponse:
    document = _decode_and_validate_document(request)
    enforce_rate_limit(user.id, "documents", default_requests=10)
    # Rate limit caps burst; the quota caps cumulative volume for the window.
    await enforce_usage_quota(user, "documents")

    try:
        extracted = await get_document_text_provider().extract_text(
            document, content_type=request.content_type
        )
    except DocumentIntelligenceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    if not extracted.text:
        raise HTTPException(status_code=422, detail="No text could be read from the document")
    try:
        analysis = await get_engine().analyze_brief(extracted.text, prompt=request.prompt)
    except EngineError as exc:
        raise _engine_failure(exc) from exc

    return DocumentAnalyzeResponse(
        filename=request.filename,
        content_type=request.content_type,
        extracted_text=extracted.text,
        suggested_title=analysis.suggested_title,
        model_output=analysis.model_output,
        model=analysis.model,
        pages=extracted.pages,
        structured_brief=analysis.structured_brief,
    )


@router.post("/opposing-brief")
async def generate_opposing_brief(
    request: OpposingBriefRequest,
    user: AuthenticatedUser = Depends(get_approved_user),  # noqa: B008
) -> OpposingBriefResponse:
    """Draft the other side's brief from counsel's extracted brief."""
    enforce_rate_limit(user.id, "opposing-brief", default_requests=5)
    await enforce_usage_quota(user, "opposing-brief")

    side = "appellee" if request.user_role == "appellant" else "appellant"
    try:
        brief = await get_engine().draft_opposing_brief(request.source_text, side)
    except EngineError as exc:
        raise _engine_failure(exc) from exc

    analysis = brief.analysis
    return OpposingBriefResponse(
        side=side,
        filename=f"ai-generated-{side}-brief.txt",
        brief_text=brief.text,
        suggested_title=analysis.suggested_title if analysis else "",
        model_output=analysis.model_output if analysis else "",
        model=brief.model,
        pages=1,
        structured_brief=analysis.structured_brief if analysis else None,
        source_truncated=brief.source_truncated,
        draft_truncated=brief.draft_truncated,
    )
