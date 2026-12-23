from typing import List, Literal, Optional

from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.services.ai_service import extract_terms
from app.services.practice_service import practice_service
from app.services.srs import GRADE_SCORES

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)


class TermCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    planetId: str = Field(min_length=1, max_length=64)
    term: str = Field(min_length=1, max_length=200)
    definition: str = Field(min_length=1, max_length=5_000)
    example: str = Field(default="", max_length=2_000)
    moonId: Optional[str] = Field(default=None, max_length=64)
    sourceRecordId: Optional[str] = Field(default=None, max_length=64)


class TermUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    term: Optional[str] = Field(default=None, min_length=1, max_length=200)
    definition: Optional[str] = Field(default=None, min_length=1, max_length=5_000)
    example: Optional[str] = Field(default=None, max_length=2_000)

    @model_validator(mode="after")
    def at_least_one(self):
        if not self.model_fields_set:
            raise ValueError("At least one field must be updated")
        # An explicit null would remove the property, and a card needs both.
        if any(name in self.model_fields_set and getattr(self, name) is None for name in ("term", "definition")):
            raise ValueError("term and definition cannot be null")
        return self


class TermReview(BaseModel):
    grade: Literal["again", "hard", "good", "easy"]


class ExtractRequest(BaseModel):
    recordId: str = Field(min_length=1, max_length=64)


@router.get("/")
def list_terms(planet_id: Optional[str] = Query(default=None, max_length=64), x_profile_id: str = ProfileHeader) -> List[dict]:
    return practice_service.list_terms(x_profile_id, planet_id)


@router.post("/", status_code=201)
def create_term(payload: TermCreate, x_profile_id: str = ProfileHeader) -> dict:
    created = practice_service.create_term(x_profile_id, payload.planetId, payload.model_dump(exclude={"planetId"}))
    if not created:
        raise HTTPException(status_code=404, detail="행성을 찾을 수 없습니다.")
    return created


@router.put("/{term_id}")
def update_term(term_id: str, payload: TermUpdate, x_profile_id: str = ProfileHeader) -> dict:
    updated = practice_service.update_term(x_profile_id, term_id, payload.model_dump(exclude_unset=True))
    if not updated:
        raise HTTPException(status_code=404, detail="용어를 찾을 수 없습니다.")
    return updated


@router.delete("/{term_id}")
def delete_term(term_id: str, x_profile_id: str = ProfileHeader) -> dict:
    if not practice_service.delete_term(x_profile_id, term_id):
        raise HTTPException(status_code=404, detail="용어를 찾을 수 없습니다.")
    # A concept only this card was about goes with it, as for notes.
    from app.services.concept_service import remove_orphans
    remove_orphans(x_profile_id)
    return {"status": "success"}


@router.post("/{term_id}/review")
def review_term(term_id: str, payload: TermReview, x_profile_id: str = ProfileHeader) -> dict:
    reviewed = practice_service.review_term(x_profile_id, term_id, GRADE_SCORES[payload.grade])
    if not reviewed:
        raise HTTPException(status_code=404, detail="용어를 찾을 수 없습니다.")
    return reviewed


@router.post("/extract")
def extract_from_record(payload: ExtractRequest, x_profile_id: str = ProfileHeader) -> List[dict]:
    """AI suggestions only; the user picks which ones to save."""
    record = practice_service.get_record(x_profile_id, payload.recordId)
    if not record:
        raise HTTPException(status_code=404, detail="기록을 찾을 수 없습니다.")
    existing = [t["term"] for t in practice_service.list_terms(x_profile_id, record["planetId"])]
    return extract_terms(record.get("title", ""), record.get("content") or record.get("summary") or "", record["planetLanguage"], existing)
