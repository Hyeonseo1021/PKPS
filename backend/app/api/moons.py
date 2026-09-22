from fastapi import APIRouter, HTTPException
from typing import List
from app.models.schemas import Moon, MoonCreate
from app.services.neo4j_service import neo4j_service

router = APIRouter()

@router.post("/{planet_id}", response_model=Moon)
def create_moon(planet_id: str, moon: MoonCreate):
    created = neo4j_service.create_moon(planet_id, moon)
    if not created:
        raise HTTPException(status_code=500, detail="Failed to create moon")
    return created
