"""Alien personalities and memory for alien calls.

Each planet has its own alien, picked from a few personalities by the planet's id (stable, no
setting to keep): the personality shapes how questions, follow-ups and feedback are worded, never
what is right. The alien also remembers: when the last call on a note went badly (score 3 or less,
within MEMORY_DAYS) and no better call came after it, the next call on that note goes back to what
was missing, and a call on a whole moon picks such a note more often.
"""
import hashlib
from datetime import datetime, timedelta, timezone

from app.db.neo4j_client import neo4j_client

MEMORY_DAYS = 90
WEAK_SCORE = 3

PERSONAS = (
    {"id": "kuru", "name": "쿠루", "title": "호기심 많은 꼬마 탐험가",
     "style": "아이처럼 호기심이 많고 '왜?'를 좋아한다. 쉬운 말과 구체적인 예를 들어 달라고 한다. 말투는 밝고 짧다."},
    {"id": "vex", "name": "벡스", "title": "깐깐한 원로 학자",
     "style": "정확한 정의와 조건을 중시한다. 언제 성립하고 언제 성립하지 않는지 따져 묻는다. 말투는 정중하고 단정하다."},
    {"id": "momo", "name": "모모", "title": "비유를 좋아하는 시인",
     "style": "느긋하고 감성적이다. 일상의 비유나 그림을 그리듯 설명해 달라고 한다. 말투는 부드럽다."},
    {"id": "zeta", "name": "제타", "title": "실용주의 기술자",
     "style": "쓸모를 중시한다. 실제로 어디에 쓰는지, 알면 무엇을 할 수 있게 되는지 묻는다. 말투는 시원시원하다."},
    {"id": "lumi", "name": "루미", "title": "다정한 선배",
     "style": "차분하고 다정하다. 처음부터 한 단계씩 순서대로 설명해 달라고 한다. 말투는 따뜻하다."},
)

PLANET_OF_MOON = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(:Moon {id: $moonId}) "
                  "RETURN p.id AS id LIMIT 1")
RECORD_LOGS = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(m:Moon)-[:HAS_ENCOUNTER_LOG]->(l:EncounterLog) "
               "WHERE l.recordId = $recordId "
               "RETURN l.date AS date, l.question AS question, l.aiFeedback AS feedback, l.masteryScore AS score "
               "ORDER BY l.date DESC LIMIT 5")
MOON_LOGS = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(m:Moon {id: $moonId})-[:HAS_ENCOUNTER_LOG]->(l:EncounterLog), "
             "(m)-[:HAS_RECORD]->(r:KnowledgeRecord) WHERE r.id = l.recordId AND coalesce(r.sourceType, '') <> 'Memo' "
             "RETURN l.recordId AS recordId, l.date AS date, l.question AS question, l.aiFeedback AS feedback, l.masteryScore AS score "
             "ORDER BY l.date DESC LIMIT 200")


def persona_for(planet_id: str | None) -> dict:
    """The planet's alien: the same one every time for the same planet."""
    digest = hashlib.sha1(str(planet_id or "").encode("utf-8")).digest()
    return PERSONAS[digest[0] % len(PERSONAS)]


def public(persona: dict) -> dict:
    return {key: persona[key] for key in ("id", "name", "title")}


def _when(value) -> datetime | None:
    try:
        when = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return when if when.tzinfo else when.replace(tzinfo=timezone.utc)


def memory_from(logs: list[dict], now: datetime | None = None) -> dict | None:
    """The call to come back to: the newest call on a note, if it went badly and is recent.
    `logs` are that note's calls, newest first."""
    if not logs:
        return None
    last = logs[0]
    now = now or datetime.now(timezone.utc)
    when = _when(last.get("date"))
    try:
        score = int(last.get("score") or 0)
    except (TypeError, ValueError):
        return None
    if not when or score < 1 or score > WEAK_SCORE or now - when > timedelta(days=MEMORY_DAYS):
        return None
    return {"date": when.isoformat(), "question": str(last.get("question") or "")[:600],
            "feedback": str(last.get("feedback") or "")[:600], "score": score}


def records_to_revisit(logs: list[dict], now: datetime | None = None) -> list[str]:
    """Notes of a moon whose last call went badly, newest first. `logs` are the moon's calls, newest first."""
    seen, out = set(), []
    for log in logs:
        record_id = log.get("recordId")
        if not record_id or record_id in seen:
            continue
        seen.add(record_id)
        if memory_from([log], now):
            out.append(record_id)
    return out


def planet_of_moon(profile_id: str, moon_id: str) -> str | None:
    with neo4j_client.get_session() as session:
        row = session.run(PLANET_OF_MOON, profileId=profile_id, moonId=moon_id).single()
    return row["id"] if row else None


def memory_for_record(profile_id: str, record_id: str) -> dict | None:
    with neo4j_client.get_session() as session:
        logs = [dict(r) for r in session.run(RECORD_LOGS, profileId=profile_id, recordId=record_id)]
    return memory_from(logs)


def revisit_in_moon(profile_id: str, moon_id: str) -> list[str]:
    with neo4j_client.get_session() as session:
        logs = [dict(r) for r in session.run(MOON_LOGS, profileId=profile_id, moonId=moon_id)]
    return records_to_revisit(logs)
