from typing import List

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.services.ai_service import AIServiceError, generate_quiz_questions
from app.services.practice_service import practice_service

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)


class QuestionsRequest(BaseModel):
    recordIds: List[str] = Field(min_length=1, max_length=20)


class RecordResult(BaseModel):
    recordId: str = Field(min_length=1, max_length=64)
    score: int = Field(ge=1, le=5)


@router.post("/questions")
def get_questions(payload: QuestionsRequest, x_profile_id: str = ProfileHeader) -> dict:
    """Quiz questions for the given records: cached ones first, the rest made by AI and saved."""
    questions, failed = [], []
    for record_id in dict.fromkeys(payload.recordIds):
        cached = practice_service.get_questions(x_profile_id, record_id)
        if cached:
            questions.extend(cached)
            continue
        record = practice_service.get_record(x_profile_id, record_id)
        if not record or record.get("sourceType") == "Memo":
            failed.append(record_id)
            continue
        try:
            made = generate_quiz_questions(record.get("title", ""), record.get("content") or record.get("summary") or "", record["planetLanguage"])
        except AIServiceError:
            failed.append(record_id)
            continue
        questions.extend(practice_service.save_questions(x_profile_id, record_id, made))
    if not questions and failed:
        raise HTTPException(status_code=502, detail="퀴즈를 만들지 못했습니다. LM Studio 서버와 모델 상태를 확인해 주세요.")
    return {"questions": questions, "failed": failed}


@router.post("/record-result")
def record_result(payload: RecordResult, x_profile_id: str = ProfileHeader) -> dict:
    """Moves a record's next review date after a practice round (score 1-5)."""
    updated = practice_service.apply_record_result(x_profile_id, payload.recordId, payload.score)
    if not updated:
        raise HTTPException(status_code=404, detail="기록을 찾을 수 없습니다.")
    return updated
