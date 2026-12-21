from fastapi import APIRouter, Header, HTTPException
from typing import List
from app.models.schemas import KnowledgeRecord, KnowledgeRecordCreate, KnowledgeRecordUpdate
from app.services.neo4j_service import neo4j_service
from app.services.asset_cleanup import remove_dropped_assets, remove_record_assets
from app.services.concept_service import remove_orphans

router = APIRouter()

@router.get("/", response_model=List[KnowledgeRecord])
def get_records(x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    return neo4j_service.get_all_records(x_profile_id)

@router.post("/", response_model=KnowledgeRecord)
def create_record(record: KnowledgeRecordCreate, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    created = neo4j_service.create_record(x_profile_id, record)
    if not created:
        raise HTTPException(status_code=500, detail="Failed to create record")
    return created

@router.put("/{record_id}", response_model=KnowledgeRecord)
def update_record(record_id: str, updates: KnowledgeRecordUpdate, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    existing = neo4j_service.get_record(record_id) if updates.content is not None else None
    updated = neo4j_service.update_record(x_profile_id, record_id, updates)
    if not updated:
        raise HTTPException(status_code=404, detail="Record not found")
    if existing:
        # Sketches deleted from the note go with the save.
        remove_dropped_assets(existing.get("content"), updates.content)
    return updated

@router.delete("/{record_id}")
def delete_record(record_id: str, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    existing = neo4j_service.get_record(record_id)
    if not neo4j_service.delete_record(x_profile_id, record_id):
        raise HTTPException(status_code=404, detail="Record not found")
    remove_record_assets((existing or {}).get("content"))
    remove_orphans(x_profile_id)
    return {"status": "success"}
