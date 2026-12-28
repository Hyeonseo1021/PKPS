"""The simulation lab: simulations made from a note, and the people of a scene who can be talked to."""
from typing import Annotated, Literal

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.services import scene_service, simulation_service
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


Line = Annotated[str, Field(min_length=1, max_length=300)]
Id = Annotated[str, Field(pattern=r"^[a-z][a-z0-9-]{0,30}$")]


class Act(BaseModel):
    id: Id
    when: Line
    needsThing: bool = True


class Thing(BaseModel):
    id: Id
    name: Line


class Turn(BaseModel):
    who: Literal["me", "them"]
    text: str = Field(min_length=1, max_length=400)


class Speech(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=40)
    role: str = Field(min_length=1, max_length=600)
    facts: list[Line] = Field(default_factory=list, max_length=20)
    acts: list[Act] = Field(default_factory=list, max_length=8)
    things: list[Thing] = Field(default_factory=list, max_length=20)
    history: list[Turn] = Field(default_factory=list, max_length=12)
    said: str = Field(min_length=1, max_length=300)


@router.post("/speak")
def speak(payload: Speech, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)) -> dict:
    """What a person of the scene answers and does. Nothing is saved."""
    try:
        return scene_service.answer(**payload.model_dump())
    except AIServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=str(error))


class Sentence(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    # What the other person had said before it.
    before: str = Field(default="", max_length=400)
    said: str = Field(min_length=1, max_length=300)


@router.post("/correct")
def correct(payload: Sentence, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)) -> dict:
    """A more natural way to say a sentence, or empty strings. Nothing is saved."""
    try:
        return scene_service.correct(payload.before, payload.said)
    except AIServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=str(error))
