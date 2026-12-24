"""What the medals count, kept on the profile (see services/achievement_service.py)."""
from typing import Dict, List, Literal, Tuple

from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

from app.services import achievement_service

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)


class Level(BaseModel):
    n: int = Field(default=0, ge=0, le=100000)
    correct: int = Field(default=0, ge=0, le=100000)


class Totals(BaseModel):
    sure: Level = Level()
    maybe: Level = Level()
    guess: Level = Level()


class CountIn(BaseModel):
    key: Literal["voyages", "repairs", "alignments"]
    by: int = Field(default=1, ge=1, le=100)


class BadgesIn(BaseModel):
    earned: Dict[str, str] = Field(max_length=200)


class Run(BaseModel):
    at: str = Field(default="", max_length=40)
    total: int = Field(ge=1, le=10_000)
    correct: int = Field(default=0, ge=0, le=10_000)
    seconds: float = Field(default=0, ge=0, le=1_000_000)
    answers: List[Tuple[float, bool]] = Field(default_factory=list, max_length=300)


class DefenseIn(BaseModel):
    planetId: str = Field(min_length=1, max_length=64)
    score: int = Field(ge=0, le=100_000_000)


class RaceIn(BaseModel):
    key: str = Field(min_length=1, max_length=200)
    run: Run


class ImportIn(BaseModel):
    crewPoints: int = Field(default=0, ge=0, le=1_000_000)
    voyages: int = Field(default=0, ge=0, le=1_000_000)
    repairs: int = Field(default=0, ge=0, le=1_000_000)
    dockings: int = Field(default=0, ge=0, le=1_000_000)  # old name, read as repairs
    alignments: int = Field(default=0, ge=0, le=1_000_000)
    confidence: Totals = Totals()
    badges: Dict[str, str] = Field(default_factory=dict, max_length=200)
    defense: Dict[str, int] = Field(default_factory=dict, max_length=500)
    races: Dict[str, Run] = Field(default_factory=dict, max_length=1000)


def _found(result):
    if result is None:
        raise HTTPException(status_code=404, detail="프로필을 찾을 수 없습니다.")
    return result


@router.get("/")
def get_achievements(x_profile_id: str = ProfileHeader) -> dict:
    return _found(achievement_service.get(x_profile_id))


@router.post("/count")
def count(payload: CountIn, x_profile_id: str = ProfileHeader) -> dict:
    return _found(achievement_service.count(x_profile_id, payload.key, payload.by))


@router.post("/confidence")
def add_confidence(payload: Totals, x_profile_id: str = ProfileHeader) -> dict:
    return _found(achievement_service.add_confidence(x_profile_id, payload.model_dump()))


@router.post("/badges")
def add_badges(payload: BadgesIn, x_profile_id: str = ProfileHeader) -> dict:
    return _found(achievement_service.add_badges(x_profile_id, payload.earned))


@router.post("/import")
def import_local(payload: ImportIn, x_profile_id: str = ProfileHeader) -> dict:
    return _found(achievement_service.import_local(x_profile_id, payload.model_dump()))


@router.post("/defense")
def set_defense(payload: DefenseIn, x_profile_id: str = ProfileHeader) -> dict:
    return _found(achievement_service.set_defense(x_profile_id, payload.planetId, payload.score))


@router.get("/race")
def get_race(key: str = Query(min_length=1, max_length=200), x_profile_id: str = ProfileHeader) -> dict:
    try:
        return {"run": achievement_service.get_race(x_profile_id, key)}
    except LookupError:
        raise HTTPException(status_code=404, detail="프로필을 찾을 수 없습니다.")


@router.put("/race")
def save_race(payload: RaceIn, x_profile_id: str = ProfileHeader) -> dict:
    if not achievement_service.save_race(x_profile_id, payload.key, payload.run.model_dump()):
        raise HTTPException(status_code=404, detail="프로필을 찾을 수 없습니다.")
    return {"ok": True}
