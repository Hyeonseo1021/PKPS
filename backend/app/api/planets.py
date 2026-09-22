from fastapi import APIRouter, HTTPException
from typing import List
from app.models.schemas import Planet, PlanetCreate
from app.services.neo4j_service import neo4j_service

router = APIRouter()

@router.get("/", response_model=List[Planet])
def get_planets():
    return neo4j_service.get_all_planets()

@router.post("/", response_model=Planet)
def create_planet(planet: PlanetCreate):
    created = neo4j_service.create_planet(planet)
    if not created:
        raise HTTPException(status_code=500, detail="Failed to create planet")
    return created

@router.delete("/{planet_id}")
def delete_planet(planet_id: str):
    return neo4j_service.delete_planet(planet_id)
