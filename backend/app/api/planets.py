from fastapi import APIRouter, Header, HTTPException
from typing import List
from app.models.schemas import Planet, PlanetCreate, PlanetUpdate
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
    updated = neo4j_service.update_planet(x_profile_id, planet_id, payload.name, payload.difficulty, payload.language)
    if not updated:
        raise HTTPException(status_code=404, detail="Planet not found")
    return updated

@router.delete("/{planet_id}")
def delete_planet(planet_id: str, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    if not neo4j_service.delete_planet(x_profile_id, planet_id):
        raise HTTPException(status_code=404, detail="Planet not found")
    return {"status": "success"}
