"""Presentation practice: outline, audience questions, review and history."""
import json
import uuid
from datetime import datetime, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.db.neo4j_client import neo4j_client
from app.models.schemas import FollowUpTurn
from app.services.ai_service import _plain_text
from app.services.practice_service import practice_service
from app.services.talk_ai import evaluate_talk, generate_outline, generate_questions

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)
Audience = Literal["peer", "professor", "beginner", "interviewer"]


class TalkRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    recordIds: List[str] = Field(min_length=1, max_length=10)
    title: str = Field(min_length=1, max_length=200)
    audience: Audience = "peer"
    minutes: int = Field(default=3, ge=1, le=20)


class QuestionsRequest(TalkRequest):
    transcript: str = Field(min_length=1, max_length=30_000)


class EvaluateRequest(QuestionsRequest):
    durationSeconds: int = Field(ge=0, le=3600)
    qa: List[FollowUpTurn] = Field(default_factory=list, max_length=5)


def _material(profile_id: str, record_ids: list[str]) -> tuple[list[dict], str, str]:
    """The chosen records (owned by this profile), their text joined, and the planet language."""
    records = [practice_service.get_record(profile_id, rid) for rid in dict.fromkeys(record_ids)]
    if not records or any(r is None for r in records):
        raise HTTPException(status_code=404, detail="Knowledge record not found.")
    text = "\n\n".join(f"## {r.get('title', '')}\n{_plain_text(r.get('content') or r.get('summary') or '')}" for r in records)
    return records, text, records[0]["planetLanguage"]


@router.post("/outline")
def outline(payload: TalkRequest, x_profile_id: str = ProfileHeader):
    _, material, language = _material(x_profile_id, payload.recordIds)
    return generate_outline(payload.title, material, payload.minutes, payload.audience, language)


@router.post("/questions")
def questions(payload: QuestionsRequest, x_profile_id: str = ProfileHeader):
    _, material, language = _material(x_profile_id, payload.recordIds)
    return {"questions": generate_questions(payload.title, material, payload.transcript, payload.audience, language)}


@router.post("/evaluate")
def evaluate(payload: EvaluateRequest, x_profile_id: str = ProfileHeader):
    records, material, language = _material(x_profile_id, payload.recordIds)
    qa = [turn.model_dump() for turn in payload.qa]
    review = evaluate_talk(payload.title, material, payload.transcript, qa, payload.minutes,
                           payload.durationSeconds, payload.audience, language)
    talk = {
        "id": str(uuid.uuid4()), "createdAt": datetime.now(timezone.utc).isoformat(),
        "title": payload.title, "recordIds": [r["id"] for r in records], "audience": payload.audience,
        "minutes": payload.minutes, "seconds": payload.durationSeconds, "score": review["score"],
        "transcript": payload.transcript, "qa": json.dumps(qa, ensure_ascii=False),
        "review": json.dumps(review, ensure_ascii=False),
    }
    with neo4j_client.get_session() as session:
        session.run("MATCH (p:Profile {id: $profileId}) CREATE (p)-[:HAS_TALK]->(t:TalkLog) SET t = $talk",
                    profileId=x_profile_id, talk=talk).consume()
    # Explaining a topic out loud is a review of every record it drew on.
    for record in records:
        practice_service.apply_record_result(x_profile_id, record["id"], review["score"])
    practice_service.log_study(x_profile_id, items=1, correct=int(review["score"] >= 3), seconds=payload.durationSeconds)
    return {"id": talk["id"], "createdAt": talk["createdAt"], **review}


@router.get("/")
def history(x_profile_id: str = ProfileHeader, limit: int = 10):
    """Recent talks, newest first, without transcripts."""
    query = ("MATCH (:Profile {id: $profileId})-[:HAS_TALK]->(t:TalkLog) "
             "RETURN t.id AS id, t.createdAt AS createdAt, t.title AS title, t.minutes AS minutes, "
             "t.seconds AS seconds, t.score AS score, t.audience AS audience, t.recordIds AS recordIds "
             "ORDER BY t.createdAt DESC LIMIT $limit")
    with neo4j_client.get_session() as session:
        return [dict(row) for row in session.run(query, profileId=x_profile_id, limit=max(1, min(limit, 50)))]


@router.get("/{talk_id}")
def talk_detail(talk_id: str, x_profile_id: str = ProfileHeader):
    """One past talk in full: transcript, audience questions and answers, and the review."""
    with neo4j_client.get_session() as session:
        row = session.run("MATCH (:Profile {id: $profileId})-[:HAS_TALK]->(t:TalkLog {id: $id}) RETURN properties(t) AS t",
                          profileId=x_profile_id, id=talk_id).single()
    if not row:
        raise HTTPException(status_code=404, detail="발표 기록을 찾을 수 없습니다.")
    talk = dict(row["t"])
    for key, empty in (("qa", []), ("review", {})):
        try:
            talk[key] = json.loads(talk.get(key) or "null") or empty
        except ValueError:
            talk[key] = empty
    return talk
