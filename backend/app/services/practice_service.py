"""Glossary terms (per planet), cached quiz questions (per record) and practice results."""

import json
import uuid
from datetime import datetime, timezone

from app.core.languages import normalize_language
from app.db.neo4j_client import neo4j_client
from app.services.srs import blend_understanding, local_today, schedule_after_review

OWNED_PLANET = "(:Profile {id: $profileId})-[:OWNS]->(p:Planet {id: $planetId})"
OWNED_TERM = "(:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_TERM]->(t:Term {id: $id})"
OWNED_RECORD = "(:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord {id: $recordId})"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class PracticeService:
    # --- terms ---
    def list_terms(self, profile_id: str, planet_id: str | None = None):
        where = "{id: $planetId}" if planet_id else ""
        query = f"""
        MATCH (:Profile {{id: $profileId}})-[:OWNS]->(p:Planet {where})-[:HAS_TERM]->(t:Term)
        RETURN t, p.id AS planetId ORDER BY toLower(t.term)
        """
        with neo4j_client.get_session() as session:
            return [{**dict(row["t"]), "planetId": row["planetId"]} for row in session.run(query, profileId=profile_id, planetId=planet_id)]

    def create_term(self, profile_id: str, planet_id: str, data: dict):
        now = _now()
        props = {
            "id": str(uuid.uuid4()), "term": data["term"], "definition": data["definition"],
            "example": data.get("example") or "", "moonId": data.get("moonId"), "sourceRecordId": data.get("sourceRecordId"),
            "reviewStage": 0, "interval": 1, "easeFactor": 2.5, "nextReviewDate": None,
            "createdAt": now, "updatedAt": now,
        }
        query = f"MATCH {OWNED_PLANET} CREATE (p)-[:HAS_TERM]->(t:Term) SET t = $props RETURN t, p.id AS planetId"
        with neo4j_client.get_session() as session:
            row = session.run(query, profileId=profile_id, planetId=planet_id, props=props).single()
            return {**dict(row["t"]), "planetId": row["planetId"]} if row else None

    def update_term(self, profile_id: str, term_id: str, data: dict):
        query = f"MATCH {OWNED_TERM} SET t += $data, t.updatedAt = $now RETURN t, p.id AS planetId"
        with neo4j_client.get_session() as session:
            row = session.run(query, profileId=profile_id, id=term_id, data=data, now=_now()).single()
            return {**dict(row["t"]), "planetId": row["planetId"]} if row else None

    def delete_term(self, profile_id: str, term_id: str) -> bool:
        query = f"MATCH {OWNED_TERM} DETACH DELETE t RETURN count(t) AS deleted"
        with neo4j_client.get_session() as session:
            return session.run(query, profileId=profile_id, id=term_id).single()["deleted"] > 0

    def review_term(self, profile_id: str, term_id: str, score: int):
        with neo4j_client.get_session() as session:
            row = session.run(f"MATCH {OWNED_TERM} RETURN t, p.examDate AS examDate", profileId=profile_id, id=term_id).single()
            if not row:
                return None
            term = dict(row["t"])
            schedule = schedule_after_review(term, score, exam_date=row["examDate"])
            data = {k: schedule[k] for k in ("reviewStage", "interval", "easeFactor", "nextReviewDate") if k in schedule}
            data["lastReviewedAt"] = schedule["reviewedAt"]
            row = session.run(f"MATCH {OWNED_TERM} SET t += $data RETURN t, p.id AS planetId", profileId=profile_id, id=term_id, data=data).single()
            return {**dict(row["t"]), "planetId": row["planetId"]}

    # --- records used by practice ---
    def get_record(self, profile_id: str, record_id: str):
        query = f"MATCH {OWNED_RECORD} RETURN r, p.language AS language, p.id AS planetId, p.examDate AS examDate"
        with neo4j_client.get_session() as session:
            row = session.run(query, profileId=profile_id, recordId=record_id).single()
            if not row:
                return None
            return {**dict(row["r"]), "planetLanguage": normalize_language(row["language"]), "planetId": row["planetId"],
                    "planetExamDate": row["examDate"]}

    def apply_record_result(self, profile_id: str, record_id: str, score: int):
        """Feeds a practice score (1-5) into the record's review schedule."""
        record = self.get_record(profile_id, record_id)
        if not record:
            return None
        schedule = schedule_after_review(record, score, exam_date=record.get("planetExamDate"))
        data = {k: schedule[k] for k in ("reviewStage", "interval", "easeFactor", "nextReviewDate") if k in schedule}
        data["understandingLevel"] = blend_understanding(record.get("understandingLevel"), score)
        query = f"MATCH {OWNED_RECORD} SET r += $data, r.updatedAt = $now RETURN r"
        with neo4j_client.get_session() as session:
            row = session.run(query, profileId=profile_id, recordId=record_id, data=data, now=schedule["reviewedAt"]).single()
            return dict(row["r"]) if row else None

    # --- cached quiz questions ---
    @staticmethod
    def _question(row) -> dict:
        q = dict(row["q"])
        q["choices"] = json.loads(q.get("choices") or "[]")
        q["recordId"] = row["recordId"]
        return q

    def get_questions(self, profile_id: str, record_id: str) -> list[dict]:
        query = f"MATCH {OWNED_RECORD}-[:HAS_QUESTION]->(q:Question) RETURN q, r.id AS recordId ORDER BY q.order"
        with neo4j_client.get_session() as session:
            return [self._question(row) for row in session.run(query, profileId=profile_id, recordId=record_id)]

    def delete_questions(self, profile_id: str, record_id: str) -> None:
        query = f"MATCH {OWNED_RECORD}-[:HAS_QUESTION]->(q:Question) DETACH DELETE q"
        with neo4j_client.get_session() as session:
            session.run(query, profileId=profile_id, recordId=record_id).consume()

    def save_questions(self, profile_id: str, record_id: str, questions: list[dict]) -> list[dict]:
        items = [
            {"id": str(uuid.uuid4()), "order": i, "type": q["type"], "question": q["question"],
             "choices": json.dumps(q.get("choices") or [], ensure_ascii=False), "answer": q["answer"],
             "explanation": q.get("explanation") or "", "createdAt": _now()}
            for i, q in enumerate(questions)
        ]
        query = f"""
        MATCH {OWNED_RECORD}
        UNWIND $items AS item
        CREATE (r)-[:HAS_QUESTION]->(q:Question)
        SET q = item
        RETURN q, r.id AS recordId ORDER BY q.order
        """
        with neo4j_client.get_session() as session:
            return [self._question(row) for row in session.run(query, profileId=profile_id, recordId=record_id, items=items)]

    # --- missed items: wrong in practice and not answered right since ---
    def record_outcomes(self, profile_id: str, outcomes: list[dict], now: str | None = None) -> int:
        """Updates missCount/missedAt from one session's answers (see miss_updates)."""
        updates = miss_updates(outcomes)
        rows = {kind: [u for u in updates if u["kind"] == kind] for kind in ("record", "term")}
        paths = {
            "record": "(:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(n:KnowledgeRecord {id: row.id})",
            "term": "(:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_TERM]->(n:Term {id: row.id})",
        }
        changed = 0
        with neo4j_client.get_session() as session:
            for kind, path in paths.items():
                if not rows[kind]:
                    continue
                query = (
                    f"UNWIND $rows AS row MATCH {path} "
                    "WITH n, row, CASE WHEN row.reset THEN row.misses ELSE coalesce(n.missCount, 0) + row.misses END AS total "
                    "SET n.missCount = CASE WHEN total > 0 THEN toInteger(CASE WHEN total > $cap THEN $cap ELSE total END) ELSE null END, "
                    "    n.missedAt = CASE WHEN total > 0 THEN CASE WHEN row.misses > 0 THEN $now ELSE n.missedAt END ELSE null END "
                    "RETURN count(n) AS changed"
                )
                changed += session.run(query, profileId=profile_id, rows=rows[kind], now=now or _now(), cap=MISS_CAP).single()["changed"]
        return changed

    # --- study history: one StudyDay per local calendar day ---
    def log_study(self, profile_id: str, items: int, correct: int, seconds: int = 0, sessions: int = 1, day: str | None = None):
        query = """
        MATCH (profile:Profile {id: $profileId})
        MERGE (profile)-[:HAS_DAY]->(d:StudyDay {date: $date})
        ON CREATE SET d.items = 0, d.correct = 0, d.sessions = 0, d.seconds = 0
        SET d.items = d.items + $items, d.correct = d.correct + $correct,
            d.sessions = d.sessions + $sessions, d.seconds = d.seconds + $seconds
        RETURN d
        """
        with neo4j_client.get_session() as session:
            row = session.run(query, profileId=profile_id, date=day or local_today(), items=max(0, items),
                              correct=max(0, min(correct, items)), sessions=max(0, sessions), seconds=max(0, seconds)).single()
            return dict(row["d"]) if row else None

    def study_days(self, profile_id: str, since: str) -> list[dict]:
        query = """
        MATCH (:Profile {id: $profileId})-[:HAS_DAY]->(d:StudyDay)
        WHERE d.date >= $since
        RETURN d ORDER BY d.date
        """
        with neo4j_client.get_session() as session:
            return [dict(row["d"]) for row in session.run(query, profileId=profile_id, since=since)]


MISS_CAP = 10


def miss_updates(outcomes: list[dict]) -> list[dict]:
    """Per item: how many times it was wrong this session, and whether a right answer resets the count.

    An item answered right at least once starts over from this session's misses (usually 0, which
    clears it); one only answered wrong adds its misses to the ones it already had.

    With the confidence the learner gave before answering: wrong while "sure" counts as two misses
    (a confident mistake is the most dangerous kind), and right after only a "guess" does not clear
    anything (it was luck, not knowing).
    """
    merged: dict[tuple[str, str], dict] = {}
    for outcome in outcomes:
        key = (outcome["kind"], outcome["id"])
        entry = merged.setdefault(key, {"kind": outcome["kind"], "id": outcome["id"], "misses": 0, "reset": False})
        confidence = outcome.get("confidence")
        if outcome["correct"]:
            if confidence != "guess":
                entry["reset"] = True
        else:
            entry["misses"] += 2 if confidence == "sure" else 1
    return list(merged.values())


def study_streak(dates: set[str], today: str) -> int:
    """Consecutive study days ending today (or yesterday, if today hasn't started yet)."""
    from datetime import date, timedelta
    day = date.fromisoformat(today)
    if today not in dates:
        day -= timedelta(days=1)
    streak = 0
    while day.isoformat() in dates:
        streak += 1
        day -= timedelta(days=1)
    return streak


practice_service = PracticeService()
