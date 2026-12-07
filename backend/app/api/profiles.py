from typing import List

from fastapi import APIRouter, HTTPException

from app.models.schemas import Profile, ProfileCreate
from app.services.neo4j_service import neo4j_service

router = APIRouter()


@router.get("/", response_model=List[Profile])
def get_profiles():
    return neo4j_service.get_profiles()


@router.post("/", response_model=Profile, status_code=201)
def create_profile(payload: ProfileCreate):
    return neo4j_service.create_profile(payload.name)


@router.delete("/{profile_id}", status_code=204)
def delete_profile(profile_id: str):
    if not neo4j_service.delete_profile(profile_id):
        raise HTTPException(status_code=404, detail="Profile not found")


@router.put("/{profile_id}", response_model=Profile)
def rename_profile(profile_id: str, payload: ProfileCreate):
    renamed = neo4j_service.rename_profile(profile_id, payload.name)
    if not renamed:
        raise HTTPException(status_code=404, detail="Profile not found")
    return renamed


@router.delete("/{profile_id}/universe")
def reset_universe(profile_id: str):
    """Start the solar system over: removes all planets, moons, records and review logs."""
    deleted = neo4j_service.reset_universe(profile_id)
    if deleted is None:
        raise HTTPException(status_code=404, detail="Profile not found")
    return {"deleted": deleted}
