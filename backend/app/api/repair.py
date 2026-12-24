"""Real-world problem (code name: repair): solve a situation from the subject with what one of your notes says."""
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field, model_validator

from app.services import repair_service
from app.services.ai_service import AIServiceError

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)


class CallIn(BaseModel):
    recordId: str | None = Field(default=None, min_length=1, max_length=64)
    moonId: str | None = Field(default=None, min_length=1, max_length=64)

    @model_validator(mode="after")
    def one_of(self):
        if not self.recordId and not self.moonId:
            raise ValueError("recordId 또는 moonId가 필요합니다.")
        return self


class GradeIn(BaseModel):
    callId: str = Field(min_length=1, max_length=64)
    answer: str = Field(default="", max_length=4000)
    hinted: bool = False


@router.post("/call")
def start_call(payload: CallIn, x_profile_id: str = ProfileHeader) -> dict:
    try:
        result = repair_service.start(x_profile_id, payload.recordId, payload.moonId)
    except AIServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=str(error))
    if result is None:
        raise HTTPException(status_code=404, detail="실전 문제에 쓸 기록을 찾지 못했어요.")
    return result


@router.post("/grade")
def grade_call(payload: GradeIn, x_profile_id: str = ProfileHeader) -> dict:
    try:
        result = repair_service.grade(x_profile_id, payload.callId, payload.answer, payload.hinted)
    except AIServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=str(error))
    if result is None:
        raise HTTPException(status_code=404, detail="이 문제는 이미 채점했거나 오래돼서 사라졌어요. 새 문제를 받아 주세요.")
    return result
