"""Simulations made from a note, for the simulation lab."""
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.services import simulation_service
from app.services.ai_service import AIServiceError

router = APIRouter()


class FromRecord(BaseModel):
    recordId: str = Field(min_length=1, max_length=64)
    # Made again in place of the saved one.
    fresh: bool = False


@router.post("/from-record")
def from_record(payload: FromRecord, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)) -> dict:
    try:
        result = simulation_service.for_record(x_profile_id, payload.recordId, payload.fresh)
    except AIServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=str(error))
    if result is None:
        raise HTTPException(status_code=404, detail="실험을 만들 기록을 찾지 못했어요.")
    return result
