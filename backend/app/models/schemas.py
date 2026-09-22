from pydantic import BaseModel
from typing import List, Optional

# MOON SCHEMAS
class MoonBase(BaseModel):
    name: str
    difficulty: int
    orbitRadius: float
    orbitSpeed: float
    initialAngle: float
    color: str

class MoonCreate(MoonBase):
    pass

class Moon(MoonBase):
    id: str

    class Config:
        from_attributes = True

# PLANET SCHEMAS
class PlanetBase(BaseModel):
    name: str
    difficulty: int
    orbitRadius: float
    orbitSpeed: float
    initialAngle: float
    color: str

class PlanetCreate(PlanetBase):
    pass

class Planet(PlanetBase):
    id: str
    moons: List[Moon] = []

    class Config:
        from_attributes = True

# KNOWLEDGE RECORD SCHEMAS
class KnowledgeRecordBase(BaseModel):
    moonId: str
    title: str
    summary: str
    content: str
    tags: List[str]
    understandingLevel: int
    reviewStage: Optional[int] = 0

class KnowledgeRecordCreate(KnowledgeRecordBase):
    pass

class KnowledgeRecordUpdate(BaseModel):
    title: Optional[str] = None
    summary: Optional[str] = None
    content: Optional[str] = None
    tags: Optional[List[str]] = None
    understandingLevel: Optional[int] = None
    reviewStage: Optional[int] = None

class KnowledgeRecord(KnowledgeRecordBase):
    id: str
    createdAt: str
    updatedAt: str

    class Config:
        from_attributes = True

# LOG ENTRY SCHEMAS
class LogEntryBase(BaseModel):
    title: Optional[str] = None
    content: str

class LogEntryCreate(LogEntryBase):
    pass

class LogEntry(LogEntryBase):
    id: str
    date: str

    class Config:
        from_attributes = True
