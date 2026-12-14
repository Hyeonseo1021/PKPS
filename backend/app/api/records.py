from fastapi import APIRouter, File, Header, HTTPException, UploadFile, status
from typing import List
from app.models.schemas import KnowledgeRecord, KnowledgeRecordCreate, KnowledgeRecordUpdate
from app.services.neo4j_service import neo4j_service
from app.services.asset_cleanup import remove_record_assets

router = APIRouter()

@router.get("/", response_model=List[KnowledgeRecord])
def get_records(x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    return neo4j_service.get_all_records(x_profile_id)

@router.post("/", response_model=KnowledgeRecord)
def create_record(record: KnowledgeRecordCreate, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    created = neo4j_service.create_record(x_profile_id, record)
    if not created:
        raise HTTPException(status_code=500, detail="Failed to create record")
    return created

@router.put("/{record_id}", response_model=KnowledgeRecord)
def update_record(record_id: str, updates: KnowledgeRecordUpdate, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    updated = neo4j_service.update_record(x_profile_id, record_id, updates)
    if not updated:
        raise HTTPException(status_code=404, detail="Record not found")
    return updated

@router.delete("/{record_id}")
def delete_record(record_id: str, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    existing = neo4j_service.get_record(record_id)
    if not neo4j_service.delete_record(x_profile_id, record_id):
        raise HTTPException(status_code=404, detail="Record not found")
    remove_record_assets((existing or {}).get("content"))
    return {"status": "success"}

from pydantic import BaseModel, Field
from app.core.config import settings
class IngestRequest(BaseModel):
    text: str = Field(min_length=1, max_length=settings.MAX_AI_INPUT_CHARS)

from app.services.ai_service import ingest_paper_text

def save_ingested_records(profile_id: str, moon_id: str, ai_records: list[dict], source_tag: str) -> List[KnowledgeRecord]:
    # Build every record before writing so a malformed AI result cannot leave partial cards.
    records_to_create = [
        KnowledgeRecordCreate(
            moonId=moon_id,
            title=record["title"],
            summary=record["summary"],
            content=record["content"],
            tags=["AI Generated", source_tag],
            understandingLevel=10,
        )
        for record in ai_records
    ]
    created_records = []
    for record in records_to_create:
        created = neo4j_service.create_record(profile_id, record)
        if not created:
            raise HTTPException(status_code=404, detail="위성을 찾을 수 없어 카드를 저장하지 못했습니다.")
        created_records.append(created)
    return created_records

@router.post("/ingest/{moon_id}", response_model=List[KnowledgeRecord])
def ingest_paper(moon_id: str, payload: IngestRequest, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    if not neo4j_service.moon_exists(x_profile_id, moon_id):
        raise HTTPException(status_code=404, detail="위성을 찾을 수 없습니다.")
    ai_records = ingest_paper_text(payload.text)
    return save_ingested_records(x_profile_id, moon_id, ai_records, "Paper Ingest")

import pypdf
import io

@router.post("/ingest_file/{moon_id}", response_model=List[KnowledgeRecord])
async def ingest_paper_file(moon_id: str, file: UploadFile = File(...), x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    try:
        if not file.filename or not file.filename.lower().endswith(".pdf"):
            raise HTTPException(status_code=400, detail="PDF 파일만 업로드할 수 있습니다.")
        if file.content_type not in {"application/pdf", "application/x-pdf"}:
            raise HTTPException(status_code=400, detail="PDF 형식으로 인식되지 않는 파일입니다.")
        if not neo4j_service.moon_exists(x_profile_id, moon_id):
            raise HTTPException(status_code=404, detail="위성을 찾을 수 없습니다.")
        content = await file.read(settings.MAX_UPLOAD_BYTES + 1)
        if len(content) > settings.MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"PDF 파일은 {settings.MAX_UPLOAD_BYTES // (1024 * 1024)}MB 이하여야 합니다.",
            )
        if b"%PDF-" not in content[:1024]:
            raise HTTPException(status_code=400, detail="올바른 PDF 파일이 아닙니다.")
        pdf_reader = pypdf.PdfReader(io.BytesIO(content))
        text_parts = []
        # 10페이지까지만 읽기 (토큰 한도 제한)
        for page in pdf_reader.pages[:10]:
            page_text = page.extract_text()
            if page_text:
                text_parts.append(page_text)

        text = "\n".join(text_parts)
        if len(text) > settings.MAX_AI_INPUT_CHARS:
            text = text[:settings.MAX_AI_INPUT_CHARS]

        if not text.strip():
            raise HTTPException(status_code=400, detail="PDF에서 읽을 수 있는 텍스트를 찾지 못했습니다.")

        ai_records = ingest_paper_text(text)
        return save_ingested_records(x_profile_id, moon_id, ai_records, "PDF Ingest")
    except HTTPException:
        raise
    except (pypdf.errors.PdfReadError, ValueError) as e:
        print(f"PDF Parsing Error: {e}")
        raise HTTPException(status_code=400, detail="PDF 파일을 읽을 수 없습니다.") from e
    finally:
        await file.close()
