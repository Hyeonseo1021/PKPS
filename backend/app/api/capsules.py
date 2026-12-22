"""Time capsules: questions for your future self about a note."""
from typing import Literal

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.services import capsule_service

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)


class CapsuleIn(BaseModel):
    recordId: str = Field(min_length=1, max_length=64)
    question: str = Field(min_length=1, max_length=300)
    answerThen: str = Field(default="", max_length=2000)
    days: Literal[14, 30, 90] = 30


class OpenIn(BaseModel):
    answerNow: str = Field(default="", max_length=2000)


class RateIn(BaseModel):
    rating: Literal["better", "same", "forgot"]


@router.get("/")
def list_capsules(x_profile_id: str = ProfileHeader) -> list[dict]:
    return capsule_service.list_capsules(x_profile_id)


@router.post("/")
def bury(payload: CapsuleIn, x_profile_id: str = ProfileHeader) -> dict:
    capsule = capsule_service.bury(x_profile_id, payload.recordId, payload.question, payload.answerThen, payload.days)
    if capsule is None:
        raise HTTPException(status_code=404, detail="기록을 찾을 수 없습니다.")
    return capsule


@router.post("/{capsule_id}/open")
def open_capsule(capsule_id: str, payload: OpenIn, x_profile_id: str = ProfileHeader) -> dict:
    result = capsule_service.open_capsule(x_profile_id, capsule_id, payload.answerNow)
    if result is None:
        raise HTTPException(status_code=404, detail="캡슐을 찾을 수 없습니다.")
    if result == "early":
        raise HTTPException(status_code=409, detail="아직 도착하지 않은 캡슐이에요.")
    return result


@router.post("/{capsule_id}/rate")
def rate_capsule(capsule_id: str, payload: RateIn, x_profile_id: str = ProfileHeader) -> dict:
    result = capsule_service.rate(x_profile_id, capsule_id, payload.rating)
    if result is None:
        raise HTTPException(status_code=404, detail="열어 본 캡슐만 평가할 수 있어요.")
    return result


@router.delete("/{capsule_id}")
def delete_capsule(capsule_id: str, x_profile_id: str = ProfileHeader) -> dict:
    if not capsule_service.delete(x_profile_id, capsule_id):
        raise HTTPException(status_code=404, detail="캡슐을 찾을 수 없습니다.")
    return {"deleted": True}
