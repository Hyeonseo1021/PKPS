"""Training robot repair: find and fix the robot's malfunctions in one of your notes."""
from typing import List

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field, model_validator

from app.services import crew_service
from app.services.ai_service import AIServiceError

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)


class LessonIn(BaseModel):
    recordId: str | None = Field(default=None, min_length=1, max_length=64)
    moonId: str | None = Field(default=None, min_length=1, max_length=64)

    @model_validator(mode="after")
    def one_of(self):
        if not self.recordId and not self.moonId:
            raise ValueError("recordId 또는 moonId가 필요합니다.")
        return self


class Mark(BaseModel):
    index: int = Field(ge=0, le=20)
    fix: str = Field(default="", max_length=400)


class GradeIn(BaseModel):
    lessonId: str = Field(min_length=1, max_length=64)
    marks: List[Mark] = Field(max_length=20)


@router.post("/lesson")
def start_lesson(payload: LessonIn, x_profile_id: str = ProfileHeader) -> dict:
    try:
        lesson = crew_service.start(x_profile_id, payload.recordId, payload.moonId)
    except AIServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=str(error))
    if lesson is None:
        raise HTTPException(status_code=404, detail="가르칠 기록을 찾지 못했어요.")
    return lesson


@router.post("/grade")
def grade_lesson(payload: GradeIn, x_profile_id: str = ProfileHeader) -> dict:
    result = crew_service.grade(x_profile_id, payload.lessonId, [m.model_dump() for m in payload.marks])
    if result is None:
        raise HTTPException(status_code=404, detail="이 교정은 끝났거나 오래돼서 사라졌어요. 새로 시작해 주세요.")
    return result
