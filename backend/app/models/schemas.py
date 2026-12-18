from pydantic import BaseModel, ConfigDict, Field, model_validator
from typing import List, Optional

from app.core.languages import DEFAULT_LANGUAGE, LANGUAGE_PATTERN

# MOON SCHEMAS
class MoonBase(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=120)
    difficulty: int = Field(ge=1, le=5)
    orbitRadius: float = Field(gt=0, le=1_000)
    orbitSpeed: float = Field(ge=0, le=10)
    initialAngle: float = Field(ge=0, le=6.284)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")

class ProfileCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=80)

class Profile(BaseModel):
    id: str
    name: str
    createdAt: str

class MoonCreate(MoonBase):
    pass

class Moon(MoonBase):
    id: str

    model_config = ConfigDict(from_attributes=True)

# PLANET SCHEMAS
SURFACE_KIND_PATTERN = r"^(gas|terran|desert|ocean|lava|ice|rocky)$"


class PlanetBase(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=120)
    difficulty: int = Field(ge=1, le=5)
    orbitRadius: float = Field(gt=0, le=1_000)
    orbitSpeed: float = Field(ge=0, le=10)
    initialAngle: float = Field(ge=0, le=6.284)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    # Planets created before languages existed have no value and read as Korean.
    language: str = Field(default=DEFAULT_LANGUAGE, pattern=LANGUAGE_PATTERN)
    # The kind of world drawn for it; None lets the planet's id decide (see planetSurface.ts).
    surfaceKind: Optional[str] = Field(default=None, pattern=SURFACE_KIND_PATTERN)

class PlanetCreate(PlanetBase):
    pass

class PlanetUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=120)
    difficulty: int = Field(ge=1, le=5)
    language: Optional[str] = Field(default=None, pattern=LANGUAGE_PATTERN)
    # Left out: unchanged. "auto": back to the look the planet's id picks.
    surfaceKind: Optional[str] = Field(default=None, pattern=SURFACE_KIND_PATTERN + "|^auto$")

class Planet(PlanetBase):
    id: str
    moons: List[Moon] = Field(default_factory=list)
    # Exam mode: reviews in this subject are kept before this date (YYYY-MM-DD).
    examDate: Optional[str] = None
    examName: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)

# KNOWLEDGE RECORD SCHEMAS
class KnowledgeRecordBase(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    moonId: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=240)
    summary: str = Field(max_length=5_000)
    content: str = Field(max_length=50_000)
    tags: List[str] = Field(max_length=20)
    understandingLevel: int = Field(ge=0, le=100)
    reviewStage: Optional[int] = Field(default=0, ge=0, le=100)

    # Template Metadata
    sourceType: Optional[str] = Field(default="Blank", max_length=40)
    sourceMetadata: Optional[str] = Field(default="{}", max_length=10_000)

    # SRS Fields
    nextReviewDate: Optional[str] = None
    interval: Optional[int] = Field(default=1, ge=1, le=3650)
    easeFactor: Optional[float] = Field(default=2.5, ge=1.3, le=3.0)

class KnowledgeRecordCreate(KnowledgeRecordBase):
    pass

class KnowledgeRecordUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: Optional[str] = Field(default=None, min_length=1, max_length=240)
    summary: Optional[str] = Field(default=None, max_length=5_000)
    content: Optional[str] = Field(default=None, max_length=50_000)
    tags: Optional[List[str]] = Field(default=None, max_length=20)
    understandingLevel: Optional[int] = Field(default=None, ge=0, le=100)
    reviewStage: Optional[int] = Field(default=None, ge=0, le=100)
    sourceType: Optional[str] = Field(default=None, max_length=40)
    sourceMetadata: Optional[str] = Field(default=None, max_length=10_000)
    nextReviewDate: Optional[str] = None
    interval: Optional[int] = Field(default=None, ge=1, le=3650)
    easeFactor: Optional[float] = Field(default=None, ge=1.3, le=3.0)

    @model_validator(mode="after")
    def validate_update(self):
        if not self.model_fields_set:
            raise ValueError("At least one field must be updated")
        required_fields = {"title", "summary", "content", "tags", "understandingLevel"}
        if any(getattr(self, field) is None for field in self.model_fields_set & required_fields):
            raise ValueError("Required record fields cannot be null")
        return self

class KnowledgeRecord(KnowledgeRecordBase):
    id: str
    createdAt: str
    updatedAt: str
    # Wrong in practice and not answered right since: how many times, and the last time.
    missCount: Optional[int] = None
    missedAt: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)

# ENCOUNTER LOG SCHEMAS
class EncounterLogBase(BaseModel):
    moonId: str = Field(min_length=1, max_length=64)
    question: str = Field(min_length=1, max_length=10_000)
    userAnswer: str = Field(min_length=1, max_length=20_000)
    aiFeedback: str = Field(max_length=10_000)
    masteryScore: int = Field(ge=1, le=5)

class EncounterLogCreate(EncounterLogBase):
    pass

class EncounterLog(EncounterLogBase):
    id: str
    date: str
    recordId: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)

class FollowUpTurn(BaseModel):
    """One follow-up exchange in an alien call: the alien's question and the learner's answer."""
    model_config = ConfigDict(str_strip_whitespace=True)
    question: str = Field(min_length=1, max_length=2_000)
    answer: str = Field(min_length=1, max_length=10_000)

class MissionEvaluationRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    moonId: str = Field(min_length=1, max_length=64)
    recordId: Optional[str] = Field(default=None, min_length=1, max_length=64)
    question: str = Field(min_length=1, max_length=10_000)
    userAnswer: str = Field(min_length=1, max_length=10_000)
    followUps: List[FollowUpTurn] = Field(default_factory=list, max_length=3)

class BlankSheetEvaluationRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    moonId: str = Field(min_length=1, max_length=64)
    recordId: Optional[str] = Field(default=None, min_length=1, max_length=64)
    userAnswer: str = Field(min_length=1, max_length=20_000)
