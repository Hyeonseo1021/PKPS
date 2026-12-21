"""The probe: scouting unexplored moons and supplies, and each moon's supply box."""
from typing import List, Literal

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.services import exploration_service as ex

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)
Kind = Literal["paper", "video", "blog", "docs", "github"]


class MoonScout(BaseModel):
    planetId: str = Field(min_length=1, max_length=64)


class SupplyScout(BaseModel):
    moonId: str = Field(min_length=1, max_length=64)
    kinds: List[Kind] = Field(min_length=1, max_length=5)


class WeakSpotIn(BaseModel):
    kind: Literal["record", "term"]
    id: str = Field(min_length=1, max_length=64)
    reasons: List[str] = Field(default_factory=list, max_length=6)


class WeakScout(BaseModel):
    planetId: str = Field(min_length=1, max_length=64)
    spots: List[WeakSpotIn] = Field(min_length=1, max_length=8)


class SupplyIn(BaseModel):
    kind: Kind
    title: str = Field(min_length=1, max_length=200)
    url: str = Field(pattern=r"^https?://", max_length=1000)
    source: str = Field(default="", max_length=80)
    summary: str = Field(default="", max_length=400)
    meta: str = Field(default="", max_length=60)
    reason: str = Field(default="", max_length=300)


class SupplyAdd(BaseModel):
    moonId: str = Field(min_length=1, max_length=64)
    items: List[SupplyIn] = Field(min_length=1, max_length=30)


class SupplyDone(BaseModel):
    done: bool


@router.post("/moons")
def scout_moons(payload: MoonScout, x_profile_id: str = ProfileHeader) -> dict:
    """Sub-topics this subject does not cover yet, as candidate moons."""
    result = ex.scout_moons(x_profile_id, payload.planetId)
    if result is None:
        raise HTTPException(status_code=404, detail="행성을 찾을 수 없습니다.")
    return result


@router.post("/supplies")
def scout_supplies(payload: SupplyScout, x_profile_id: str = ProfileHeader) -> dict:
    """Study material for a moon, found by real searches; nothing is saved until it is added."""
    result = ex.scout_supplies(x_profile_id, payload.moonId, list(payload.kinds))
    if result is None:
        raise HTTPException(status_code=404, detail="위성을 찾을 수 없습니다.")
    return result


@router.post("/weak")
def scout_weak(payload: WeakScout, x_profile_id: str = ProfileHeader) -> dict:
    """A repair note for each weak spot (where it goes wrong, what to hold on to, a check question),
    with a few explanations from the web for the weakest ones."""
    result = ex.scout_weak(x_profile_id, payload.planetId, [s.model_dump() for s in payload.spots])
    if result is None:
        raise HTTPException(status_code=404, detail="행성을 찾을 수 없습니다.")
    return result


@router.get("/box")
def supply_box(moonId: str, x_profile_id: str = ProfileHeader) -> list[dict]:
    return ex.list_supplies(x_profile_id, moonId)


@router.post("/box")
def add_to_box(payload: SupplyAdd, x_profile_id: str = ProfileHeader) -> list[dict]:
    added = ex.add_supplies(x_profile_id, payload.moonId, [i.model_dump() for i in payload.items])
    if added is None:
        raise HTTPException(status_code=404, detail="위성을 찾을 수 없습니다.")
    return added


@router.put("/box/{supply_id}")
def mark_done(supply_id: str, payload: SupplyDone, x_profile_id: str = ProfileHeader) -> dict:
    updated = ex.set_supply_done(x_profile_id, supply_id, payload.done)
    if not updated:
        raise HTTPException(status_code=404, detail="자료를 찾을 수 없습니다.")
    return updated


@router.delete("/box/{supply_id}")
def remove_from_box(supply_id: str, x_profile_id: str = ProfileHeader) -> dict:
    if not ex.delete_supply(x_profile_id, supply_id):
        raise HTTPException(status_code=404, detail="자료를 찾을 수 없습니다.")
    return {"status": "success"}
