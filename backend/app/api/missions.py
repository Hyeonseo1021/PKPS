import uuid
from typing import Dict

from fastapi import APIRouter, Header, HTTPException, Query

from app.core.languages import normalize_language
from app.models.schemas import BlankSheetEvaluationRequest, EncounterLog, MissionEvaluationRequest
from app.services.ai_service import evaluate_blank_sheet, evaluate_feynman_answer, generate_feynman_question
from app.services.neo4j_service import neo4j_service
from app.services.practice_service import practice_service

router = APIRouter()


@router.get("/daily", response_model=Dict)
def get_daily_mission(moon_id: str = Query(min_length=1, max_length=64), record_id: str | None = Query(default=None, min_length=1, max_length=64), x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    record = (neo4j_service.get_record_for_moon(x_profile_id, moon_id, record_id)
              if record_id else neo4j_service.get_record_by_moon_id(x_profile_id, moon_id))
    if not record:
        raise HTTPException(status_code=404, detail="Knowledge record not found for this moon.")

    topic_name = record.get("title", "Unknown Topic")
    content = record.get("content") or record.get("summary") or topic_name
    language = normalize_language(record.get("planetLanguage"))
    question = generate_feynman_question(topic_name, content, language)
    return {"mission_id": str(uuid.uuid4()), "record_id": record["id"], "topic_name": topic_name, "question": question, "language": language}


@router.post("/evaluate", response_model=EncounterLog)
def evaluate_mission(payload: MissionEvaluationRequest, x_profile_id: str = Header(alias="X-Profile-Id", min_length=1, max_length=64)):
    record = (neo4j_service.get_record_for_moon(x_profile_id, payload.moonId, payload.recordId)
              if payload.recordId else neo4j_service.get_record_by_moon_id(x_profile_id, payload.moonId))
    if not record:
        raise HTTPException(status_code=404, detail="Knowledge record not found for this moon.")

    topic_name = record.get("title", "Unknown Topic")
    content = record.get("content") or record.get("summary") or topic_name
    evaluation = evaluate_feynman_answer(topic_name, content, payload.question, payload.userAnswer,
                                         normalize_language(record.get("planetLanguage")))
    log = neo4j_service.create_encounter_log_and_update_srs(
        record_id=record["id"], moon_id=payload.moonId, question=payload.question,
        user_answer=payload.userAnswer, feedback=evaluation["feedback"], score=evaluation["score"],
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
