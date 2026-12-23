"""Import outside material as notes: preview the AI's cards first, then save the chosen ones."""
from typing import List, Literal, Optional

from fastapi import APIRouter, File, Header, HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from app.core.config import settings
from app.models.schemas import KnowledgeRecord, KnowledgeRecordCreate
from app.services import import_service
from app.services.import_service import SourceError
from app.services.neo4j_service import neo4j_service

router = APIRouter()
TEXT_SUFFIXES = (".txt", ".md", ".markdown")


class PreviewRequest(BaseModel):
    kind: Literal["text", "url"]
    text: Optional[str] = Field(default=None, max_length=settings.MAX_AI_INPUT_CHARS * 2)
    url: Optional[str] = Field(default=None, max_length=2000)
    name: str = Field(default="", max_length=200)


class Card(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    summary: str = Field(default="", max_length=5_000)
    content: str = Field(min_length=1, max_length=50_000)


class SaveRequest(BaseModel):
    cards: List[Card] = Field(min_length=1, max_length=20)
    kind: Literal["pdf", "file", "url", "text"]
    name: str = Field(default="", max_length=500)


def _preview(kind: str, name: str, read):
    try:
        text = read()
        return import_service.preview(kind, name, text)
    except SourceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/preview")
def preview(payload: PreviewRequest):
    if payload.kind == "url":
        if not payload.url:
            raise HTTPException(status_code=400, detail="웹 주소를 넣어 주세요.")
        try:
            title, text = import_service.fetch_url(payload.url)
        except SourceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        result = _preview("url", title[:200], lambda: text)
        result["url"] = payload.url
        return result
    if not payload.text or not payload.text.strip():
        raise HTTPException(status_code=400, detail="가져올 글을 붙여 넣어 주세요.")
    return _preview("text", payload.name.strip(), lambda: payload.text)


@router.post("/preview_file")
async def preview_file(file: UploadFile = File(...)):
    try:
        name = file.filename or ""
        lower = name.lower()
        if not (lower.endswith(".pdf") or lower.endswith(TEXT_SUFFIXES)):
            raise HTTPException(status_code=400, detail="PDF, TXT, MD 파일만 가져올 수 있습니다.")
        content = await file.read(settings.MAX_UPLOAD_BYTES + 1)
        if len(content) > settings.MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                                detail=f"파일은 {settings.MAX_UPLOAD_BYTES // (1024 * 1024)}MB 이하여야 합니다.")
    finally:
        await file.close()
    # Reading the file and asking the model take minutes: in a worker thread, so the rest of the app keeps answering.
    if lower.endswith(".pdf"):
        return await run_in_threadpool(_preview, "pdf", name, lambda: import_service.pdf_text(content))
    return await run_in_threadpool(_preview, "file", name, lambda: import_service.decode_text(content))


@router.post("/save/{moon_id}", response_model=List[KnowledgeRecord])
def save(moon_id: str, payload: SaveRequest, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    if not neo4j_service.moon_exists(x_profile_id, moon_id):
        raise HTTPException(status_code=404, detail="위성을 찾을 수 없습니다.")
    label = {"pdf": "PDF", "file": "파일", "url": "웹", "text": "붙여넣기"}[payload.kind]
    metadata = import_service.source_metadata(payload.kind, payload.name)
    # Build every record first so a bad card can't leave half the import saved.
    records = [
        KnowledgeRecordCreate(
            moonId=moon_id, title=card.title, summary=card.summary, content=import_service.card_html(card.content),
            tags=["가져옴", label], understandingLevel=10, sourceMetadata=metadata,
        )
        for card in payload.cards
    ]
    saved = []
    for record in records:
        created = neo4j_service.create_record(x_profile_id, record)
        if not created:
            raise HTTPException(status_code=404, detail="위성을 찾을 수 없어 카드를 저장하지 못했습니다.")
        saved.append(created)
    return saved
