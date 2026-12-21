from fastapi import APIRouter, Header, HTTPException
from app.models.schemas import Moon, MoonCreate
from app.services.neo4j_service import neo4j_service

router = APIRouter()

@router.post("/{planet_id}", response_model=Moon)
def create_moon(planet_id: str, moon: MoonCreate, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    created = neo4j_service.create_moon(x_profile_id, planet_id, moon)
    if not created:
        raise HTTPException(status_code=404, detail="Planet not found")
    return created

from pydantic import BaseModel, ConfigDict, Field
class MoonUpdateReq(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=120)
    difficulty: int = Field(ge=1, le=5)

@router.put("/{planet_id}/{moon_id}", response_model=Moon)
def update_moon(planet_id: str, moon_id: str, payload: MoonUpdateReq, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    updated = neo4j_service.update_moon(x_profile_id, planet_id, moon_id, payload.name, payload.difficulty)
    if not updated:
        raise HTTPException(status_code=404, detail="Moon not found")
    return updated

@router.delete("/{planet_id}/{moon_id}")
def delete_moon(planet_id: str, moon_id: str, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    if not neo4j_service.delete_moon(x_profile_id, planet_id, moon_id):
        raise HTTPException(status_code=404, detail="Moon not found")
    # Concepts only those notes were about go with them.
    from app.services.concept_service import remove_orphans
    remove_orphans(x_profile_id)
    return {"status": "success"}


@router.get("/{moon_id}/summary")
def get_moon_summary(moon_id: str, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    """
    Get AI-generated core summary of all records in this moon.
    """
    from app.services.ai_service import generate_moon_summary

    records = neo4j_service.get_all_records(x_profile_id)
    moon_records = [r for r in records if r.get("moonId") == moon_id]

    moon_name = "Unknown Node"
    planets = neo4j_service.get_all_planets(x_profile_id)
    for p in planets:
        for m in p.get("moons", []):
            if m.get("id") == moon_id:
                moon_name = m.get("name", moon_name)
                break

    summary = generate_moon_summary(moon_name, moon_records)
    return {"summary": summary}
