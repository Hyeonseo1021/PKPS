from fastapi import APIRouter, HTTPException
from typing import List
from app.models.schemas import KnowledgeRecord, KnowledgeRecordCreate
from app.services.neo4j_service import neo4j_service

router = APIRouter()

@router.get("/", response_model=List[KnowledgeRecord])
def get_records():
    return neo4j_service.get_all_records()

@router.post("/", response_model=KnowledgeRecord)
def create_record(record: KnowledgeRecordCreate):
    created = neo4j_service.create_record(record)
    if not created:
        raise HTTPException(status_code=500, detail="Failed to create record")
    return created
