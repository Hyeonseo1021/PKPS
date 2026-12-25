import random
import uuid
from typing import Dict

from fastapi import APIRouter, Header, HTTPException, Query

from app.core.languages import normalize_language
from app.models.schemas import BlankSheetEvaluationRequest, EncounterLog, MissionEvaluationRequest
from app.services.ai_service import evaluate_blank_sheet, evaluate_feynman_answer, generate_feynman_question, generate_follow_up
from app.services.neo4j_service import neo4j_service
from app.services.practice_service import practice_service
from app.services import alien_service, concept_service

# How often a call on a whole moon goes back to a note whose last call went badly.
REVISIT_CHANCE = 0.6

router = APIRouter()


@router.get("/daily", response_model=Dict)
def get_daily_mission(moon_id: str = Query(min_length=1, max_length=64), record_id: str | None = Query(default=None, min_length=1, max_length=64), x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    record = None
    if record_id:
        record = neo4j_service.get_record_for_moon(x_profile_id, moon_id, record_id)
    else:
        # The alien remembers: a note whose last call went badly comes up again more often.
        try:
            revisit = alien_service.revisit_in_moon(x_profile_id, moon_id)
        except Exception:
            revisit = []
        if revisit and random.random() < REVISIT_CHANCE:
            record = neo4j_service.get_record_for_moon(x_profile_id, moon_id, revisit[0])
        if not record:
            record = neo4j_service.get_record_by_moon_id(x_profile_id, moon_id)
    if not record:
        raise HTTPException(status_code=404, detail="Knowledge record not found for this moon.")

    try:
        planet_id = alien_service.planet_of_moon(x_profile_id, moon_id)
    except Exception:  # the personality is an extra; the call goes on without it
        planet_id = None
    persona = alien_service.persona_for(planet_id)
    try:
        memory = alien_service.memory_for_record(x_profile_id, record["id"])
    except Exception:
        memory = None
    topic_name = record.get("title", "Unknown Topic")
    content = record.get("content") or record.get("summary") or topic_name
    language = normalize_language(record.get("planetLanguage"))
    # Half the time, when the concept map links this note's ideas to others, the alien asks about a link.
    try:
        relations = concept_service.relations_of_record(x_profile_id, record["id"])
    except Exception:  # the map is an extra; the call goes on without it
        relations = []
    relation = concept_service.relation_prompt(random.choice(relations)) if relations and random.random() < 0.5 and not memory else None
    question = generate_feynman_question(topic_name, content, language, relation, persona=persona["style"], memory=memory)
    return {"mission_id": str(uuid.uuid4()), "record_id": record["id"], "topic_name": topic_name, "question": question,
            "language": language, "aboutRelation": relation is not None, "persona": alien_service.public(persona),
            "memory": {"date": memory["date"], "question": memory["question"], "score": memory["score"]} if memory else None}


def _persona_style(profile_id: str, moon_id: str) -> str | None:
    try:
        return alien_service.persona_for(alien_service.planet_of_moon(profile_id, moon_id))["style"]
    except Exception:
        return None


@router.get("/logs")
def get_encounter_logs(moon_id: str = Query(min_length=1, max_length=64), x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    """Past alien calls on a moon, newest first, to reread the answers and feedback."""
    return neo4j_service.get_encounter_logs(x_profile_id, moon_id)


MAX_FOLLOW_UPS = 2


@router.post("/followup")
def follow_up(payload: MissionEvaluationRequest, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    """The alien's next question about a gap in the answer, or null when it is satisfied (at most 2)."""
    if len(payload.followUps) >= MAX_FOLLOW_UPS:
        return {"followUp": None}
    record = (neo4j_service.get_record_for_moon(x_profile_id, payload.moonId, payload.recordId)
              if payload.recordId else neo4j_service.get_record_by_moon_id(x_profile_id, payload.moonId))
    if not record:
        raise HTTPException(status_code=404, detail="Knowledge record not found for this moon.")
    question = generate_follow_up(
        record.get("title", ""), record.get("content") or record.get("summary") or "",
        payload.question, payload.userAnswer, [t.model_dump() for t in payload.followUps],
        normalize_language(record.get("planetLanguage")), persona=_persona_style(x_profile_id, payload.moonId),
    )
    return {"followUp": question}


@router.post("/evaluate", response_model=EncounterLog)
def evaluate_mission(payload: MissionEvaluationRequest, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    record = (neo4j_service.get_record_for_moon(x_profile_id, payload.moonId, payload.recordId)
              if payload.recordId else neo4j_service.get_record_by_moon_id(x_profile_id, payload.moonId))
    if not record:
        raise HTTPException(status_code=404, detail="Knowledge record not found for this moon.")

    topic_name = record.get("title", "Unknown Topic")
    content = record.get("content") or record.get("summary") or topic_name
    follow_ups = [turn.model_dump() for turn in payload.followUps]
    evaluation = evaluate_feynman_answer(topic_name, content, payload.question, payload.userAnswer,
                                         normalize_language(record.get("planetLanguage")), follow_ups,
                                         persona=_persona_style(x_profile_id, payload.moonId))
    # The log keeps the whole call so it can be reread later.
    full_answer = (payload.userAnswer + "".join(f"\n\n[꼬리 질문] {t['question']}\n{t['answer']}" for t in follow_ups))[:20_000]
    log = neo4j_service.create_encounter_log_and_update_srs(
        record_id=record["id"], moon_id=payload.moonId, question=payload.question,
        user_answer=full_answer, feedback=evaluation["feedback"], score=evaluation["score"],
    )
    if not log:
        raise HTTPException(status_code=404, detail="Knowledge record not found for this moon.")
    practice_service.log_study(x_profile_id, items=1, correct=int(evaluation["score"] >= 3))
    return log


@router.get("/blank-sheet/moon/{moon_id}")
def get_moon_blank_sheet(moon_id: str, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    record = neo4j_service.get_random_record_by_moon_id(x_profile_id, moon_id)
    if not record:
        raise HTTPException(status_code=404, detail="No knowledge record found for this moon.")
    return {"moon_id": record["moonId"], "record_id": record["id"], "topic_name": record.get("title", "Unknown Topic")}


@router.post("/blank-sheet/evaluate")
def evaluate_blank_sheet_mission(payload: BlankSheetEvaluationRequest, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    # Grade against the card that was shown, not whichever card in the moon is newest.
    record = (neo4j_service.get_record_for_moon(x_profile_id, payload.moonId, payload.recordId)
              if payload.recordId else neo4j_service.get_record_by_moon_id(x_profile_id, payload.moonId))
    if not record:
        raise HTTPException(status_code=404, detail="Record not found for this moon.")

    topic_name = record.get("title", "Unknown Topic")
    content = record.get("content") or record.get("summary") or topic_name
    result = evaluate_blank_sheet(topic_name, content, payload.userAnswer)
    # Recall counts like a review: share of key ideas remembered -> score 1-5.
    remembered, missed = len(result["remembered"]), len(result["missed"])
    if remembered + missed:
        score = 1 + round(4 * remembered / (remembered + missed))
        practice_service.apply_record_result(x_profile_id, record["id"], score)
        practice_service.log_study(x_profile_id, items=1, correct=int(score >= 3))
    return result
