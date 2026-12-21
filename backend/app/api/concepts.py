"""The concept map: concepts, what notes and cards are about, and how concepts relate."""
from typing import List, Literal

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.services import concept_service as cs

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)
Source = Literal["record", "term"]
Kind = Literal["prerequisite", "is_a", "part_of", "contrasts", "related"]


class ProposeRequest(BaseModel):
    source: Source
    sourceId: str = Field(min_length=1, max_length=64)


class ConceptIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    aliases: List[str] = Field(default_factory=list, max_length=8)
    description: str = Field(default="", max_length=300)


class RelationIn(BaseModel):
    model_config = {"populate_by_name": True}
    from_: str = Field(alias="from", min_length=1, max_length=80)
    to: str = Field(min_length=1, max_length=80)
    kind: Kind


class ApplyRequest(BaseModel):
    source: Source
    sourceId: str = Field(min_length=1, max_length=64)
    concepts: List[ConceptIn] = Field(max_length=12)
    relations: List[RelationIn] = Field(default_factory=list, max_length=20)


class RenameRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class MergeRequest(BaseModel):
    intoId: str = Field(min_length=1, max_length=64)


class LinkRequest(BaseModel):
    model_config = {"populate_by_name": True}
    from_: str = Field(alias="from", min_length=1, max_length=64)
    to: str = Field(min_length=1, max_length=64)
    kind: Kind


def _missing(what: str = "개념") -> HTTPException:
    return HTTPException(status_code=404, detail=f"{what}을 찾을 수 없습니다.")


@router.get("/")
def concept_graph(x_profile_id: str = ProfileHeader) -> dict:
    return cs.graph(x_profile_id)


@router.post("/propose")
def propose(payload: ProposeRequest, x_profile_id: str = ProfileHeader) -> dict:
    """AI candidates for the concepts in a note or card, and their relations. Nothing is saved."""
    result = cs.propose(x_profile_id, payload.source, payload.sourceId)
    if result is None:
        raise _missing("기록")
    return result


@router.post("/apply")
def apply(payload: ApplyRequest, x_profile_id: str = ProfileHeader) -> list[dict]:
    saved = cs.apply(x_profile_id, payload.source, payload.sourceId, [c.model_dump() for c in payload.concepts],
                     [{"from": r.from_, "to": r.to, "kind": r.kind} for r in payload.relations])
    if saved is None:
        raise _missing("기록")
    return saved


@router.get("/of/{source}/{source_id}")
def concepts_of(source: Source, source_id: str, x_profile_id: str = ProfileHeader) -> list[dict]:
    return cs.concepts_of(x_profile_id, source, source_id)


@router.delete("/of/{source}/{source_id}/{concept_id}")
def unlink(source: Source, source_id: str, concept_id: str, x_profile_id: str = ProfileHeader) -> dict:
    if not cs.unlink_source(x_profile_id, source, source_id, concept_id):
        raise _missing()
    cs.remove_orphans(x_profile_id)
    return {"status": "success"}


@router.post("/links")
def add_link(payload: LinkRequest, x_profile_id: str = ProfileHeader) -> dict:
    if not cs.add_link(x_profile_id, payload.from_, payload.to, payload.kind):
        raise _missing()
    return {"status": "success"}


@router.delete("/links/{from_id}/{to_id}/{kind}")
def delete_link(from_id: str, to_id: str, kind: Kind, x_profile_id: str = ProfileHeader) -> dict:
    if not cs.delete_link(x_profile_id, from_id, to_id, kind):
        raise _missing("관계")
    return {"status": "success"}


@router.get("/{concept_id}")
def concept_detail(concept_id: str, x_profile_id: str = ProfileHeader) -> dict:
    result = cs.detail(x_profile_id, concept_id)
    if result is None:
        raise _missing()
    return result


@router.put("/{concept_id}")
def rename(concept_id: str, payload: RenameRequest, x_profile_id: str = ProfileHeader) -> dict:
    if not cs.rename(x_profile_id, concept_id, payload.name):
        raise _missing()
    return {"status": "success"}


@router.post("/{concept_id}/merge")
def merge(concept_id: str, payload: MergeRequest, x_profile_id: str = ProfileHeader) -> dict:
    if not cs.merge(x_profile_id, concept_id, payload.intoId):
        raise _missing()
    return {"status": "success"}


@router.delete("/{concept_id}")
def delete(concept_id: str, x_profile_id: str = ProfileHeader) -> dict:
    if not cs.delete(x_profile_id, concept_id):
        raise _missing()
    return {"status": "success"}
