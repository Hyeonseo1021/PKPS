"""Docking: put the steps of a process from your notes in order."""
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field, model_validator

from app.services import docking_service
from app.services.ai_service import AIServiceError

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)


class MissionIn(BaseModel):
    recordId: str | None = Field(default=None, min_length=1, max_length=64)
    moonId: str | None = Field(default=None, min_length=1, max_length=64)

    @model_validator(mode="after")
    def one_of(self):
        if not self.recordId and not self.moonId:
            raise ValueError("recordId 또는 moonId가 필요합니다.")
        return self


@router.post("/mission")
def mission(payload: MissionIn, x_profile_id: str = ProfileHeader) -> dict:
    try:
        result = docking_service.mission(x_profile_id, payload.recordId, payload.moonId)
    except AIServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=str(error))
    if result is None:
        raise HTTPException(status_code=404, detail="도킹할 기록을 찾지 못했어요.")
    return result
