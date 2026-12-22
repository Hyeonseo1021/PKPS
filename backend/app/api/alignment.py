"""Planet alignment: a question that ties two subjects together through the concept map."""
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.services import alignment_service
from app.services.ai_service import AIServiceError

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)


class ConceptRef(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=300)


class QuestionIn(BaseModel):
    planetA: str = Field(min_length=1, max_length=64)
    planetB: str = Field(min_length=1, max_length=64)
    conceptA: ConceptRef
    conceptB: ConceptRef | None = None
    kind: str | None = Field(default=None, max_length=20)


class GradeIn(BaseModel):
    question: str = Field(min_length=1, max_length=400)
    expected: str = Field(min_length=1, max_length=800)
    given: str = Field(min_length=1, max_length=2000)


@router.post("/question")
def make_question(payload: QuestionIn, x_profile_id: str = ProfileHeader) -> dict:
    try:
        result = alignment_service.question(x_profile_id, payload.planetA, payload.planetB, payload.conceptA.model_dump(),
                                            payload.conceptB.model_dump() if payload.conceptB else None, payload.kind)
    except AIServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=str(error))
    if result is None:
        raise HTTPException(status_code=404, detail="두 행성을 찾을 수 없어요.")
    return result


@router.post("/grade")
def grade(payload: GradeIn, x_profile_id: str = ProfileHeader) -> dict:
    try:
        return alignment_service.grade(payload.question, payload.expected, payload.given)
    except AIServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=str(error))
