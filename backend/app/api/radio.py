"""Space radio: a note's spoken review segment."""
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.services import radio_service
from app.services.ai_service import AIServiceError

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)


class SegmentIn(BaseModel):
    recordId: str = Field(min_length=1, max_length=64)


@router.post("/segment")
def segment(payload: SegmentIn, x_profile_id: str = ProfileHeader) -> dict:
    try:
        result = radio_service.segment(x_profile_id, payload.recordId)
    except AIServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=str(error))
    if result is None:
        raise HTTPException(status_code=404, detail="방송할 기록을 찾지 못했어요.")
    return result
