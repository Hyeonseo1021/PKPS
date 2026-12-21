from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field
from app.models.schemas import Planet, PlanetCreate, PlanetUpdate
from app.services import exam_service
from app.services.neo4j_service import neo4j_service

router = APIRouter()

@router.get("/", response_model=List[Planet])
def get_planets(x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    return neo4j_service.get_all_planets(x_profile_id)

@router.post("/", response_model=Planet)
def create_planet(planet: PlanetCreate, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    created = neo4j_service.create_planet(x_profile_id, planet)
    if not created:
        raise HTTPException(status_code=404, detail="Profile not found")
    return created

@router.put("/{planet_id}", response_model=Planet)
def update_planet(planet_id: str, payload: PlanetUpdate, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    updated = neo4j_service.update_planet(x_profile_id, planet_id, payload.name, payload.difficulty, payload.language, payload.surfaceKind)
    if not updated:
        raise HTTPException(status_code=404, detail="Planet not found")
    return updated

@router.delete("/{planet_id}")
def delete_planet(planet_id: str, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    if not neo4j_service.delete_planet(x_profile_id, planet_id):
        raise HTTPException(status_code=404, detail="Planet not found")
    # Concepts only those notes were about go with them.
    from app.services.concept_service import remove_orphans
    remove_orphans(x_profile_id)
    return {"status": "success"}


class ExamSettings(BaseModel):
    examDate: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    examName: Optional[str] = Field(default=None, max_length=60)


@router.put("/{planet_id}/exam")
def set_exam(planet_id: str, payload: ExamSettings, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    """Sets or clears a subject's exam; reviews that would come after it are pulled before it."""
    if payload.examDate:
        try:
            date.fromisoformat(payload.examDate)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="날짜가 올바르지 않습니다.") from exc
    result = exam_service.set_exam(x_profile_id, planet_id, payload.examDate, (payload.examName or "").strip() or None)
    if result is None:
        raise HTTPException(status_code=404, detail="Planet not found")
    return result
