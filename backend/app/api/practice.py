from datetime import date, timedelta
from typing import List, Literal

from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

from app.services import progress_service
from app.services.ai_service import AIServiceError, generate_quiz_questions, grade_short_answer, translate_to_korean
from app.services.practice_service import practice_service, study_streak
from app.services.srs import local_today

router = APIRouter()
ProfileHeader = Header(alias="X-Profile-Id", min_length=1, max_length=64)


class QuestionsRequest(BaseModel):
    recordIds: List[str] = Field(min_length=1, max_length=20)
    # A new set in place of the saved one, asking about other things than before.
    fresh: bool = False


class ShortAnswer(BaseModel):
    recordId: str = Field(min_length=1, max_length=64)
    question: str = Field(min_length=1, max_length=1_000)
    expected: str = Field(min_length=1, max_length=500)
    given: str = Field(min_length=1, max_length=1_000)


class SessionResult(BaseModel):
    total: int = Field(ge=0, le=1000)
    correct: int = Field(ge=0, le=1000)
    seconds: int = Field(default=0, ge=0, le=24 * 3600)


class RecordResult(BaseModel):
    recordId: str = Field(min_length=1, max_length=64)
    score: int = Field(ge=1, le=5)


@router.post("/questions")
def get_questions(payload: QuestionsRequest, x_profile_id: str = ProfileHeader) -> dict:
    """Quiz questions for the given records: cached ones first, the rest made by AI and saved."""
    questions, failed = [], []
    for record_id in dict.fromkeys(payload.recordIds):
        cached = practice_service.get_questions(x_profile_id, record_id)
        if cached and not payload.fresh:
            questions.extend(cached)
            continue
        record = practice_service.get_record(x_profile_id, record_id)
        if not record or record.get("sourceType") == "Memo":
            failed.append(record_id)
            continue
        try:
            made = generate_quiz_questions(record.get("title", ""), record.get("content") or record.get("summary") or "",
                                           record["planetLanguage"], **({"avoid": [q["question"] for q in cached]} if cached else {}))
        except AIServiceError:
            if cached:  # keep the old set rather than nothing
                questions.extend(cached)
            else:
                failed.append(record_id)
            continue
        if cached:
            practice_service.delete_questions(x_profile_id, record_id)
        questions.extend(practice_service.save_questions(x_profile_id, record_id, made))
    if not questions and failed:
        raise HTTPException(status_code=502, detail="퀴즈를 만들지 못했습니다. LM Studio 서버와 모델 상태를 확인해 주세요.")
    return {"questions": questions, "failed": failed}


@router.post("/grade-short")
def grade_short(payload: ShortAnswer, x_profile_id: str = ProfileHeader) -> dict:
    """AI judgement of a short answer that did not match the model answer word for word."""
    record = practice_service.get_record(x_profile_id, payload.recordId)
    if not record:
        raise HTTPException(status_code=404, detail="기록을 찾을 수 없습니다.")
    return grade_short_answer(payload.question, payload.expected, payload.given, record["planetLanguage"])


@router.post("/record-result")
def record_result(payload: RecordResult, x_profile_id: str = ProfileHeader) -> dict:
    """Moves a record's next review date after a practice round (score 1-5)."""
    updated = practice_service.apply_record_result(x_profile_id, payload.recordId, payload.score)
    if not updated:
        raise HTTPException(status_code=404, detail="기록을 찾을 수 없습니다.")
    return updated


@router.post("/session")
def finish_session(payload: SessionResult, x_profile_id: str = ProfileHeader) -> dict:
    """Adds a finished practice round to today's study history."""
    day = practice_service.log_study(x_profile_id, payload.total, payload.correct, payload.seconds)
    if not day:
        raise HTTPException(status_code=404, detail="프로필을 찾을 수 없습니다.")
    return day


class Outcome(BaseModel):
    kind: Literal["record", "term"]
    id: str = Field(min_length=1, max_length=64)
    correct: bool
    # How sure the learner said they were before answering (the confidence gauge).
    confidence: Literal["sure", "maybe", "guess"] | None = None


class Outcomes(BaseModel):
    outcomes: List[Outcome] = Field(max_length=500)


@router.post("/outcomes")
def save_outcomes(payload: Outcomes, x_profile_id: str = ProfileHeader) -> dict:
    """Remembers what was missed in a session (and forgets what was answered right)."""
    return {"changed": practice_service.record_outcomes(x_profile_id, [o.model_dump() for o in payload.outcomes])}


class TranslateRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


@router.post("/translate")
def translate(payload: TranslateRequest) -> dict:
    """Korean meaning of a question asked in the study language (alien call, quiz, talk)."""
    return {"korean": translate_to_korean(payload.text)}


@router.get("/progress")
def get_progress(days: int = Query(default=90, ge=7, le=400), x_profile_id: str = ProfileHeader) -> dict:
    """Average understanding, notes and mastered notes per subject, one point a day."""
    since = (date.fromisoformat(local_today()) - timedelta(days=days - 1)).isoformat()
    return {"planets": progress_service.progress(x_profile_id, since)}


@router.get("/stats")
def get_stats(days: int = Query(default=140, ge=7, le=400), x_profile_id: str = ProfileHeader) -> dict:
    """Daily study history for the heatmap, plus the current streak."""
    today = local_today()
    since = (date.fromisoformat(today) - timedelta(days=days - 1)).isoformat()
    history = practice_service.study_days(x_profile_id, since)
    active = {d["date"] for d in history if d.get("items", 0) > 0}
    today_row = next((d for d in history if d["date"] == today), None)
    return {
        "today": today,
        "days": history,
        "streak": study_streak(active, today),
        "todayItems": today_row.get("items", 0) if today_row else 0,
    }
