"""Time capsules: a question left for your future self about one note, opened weeks later.

(:Profile)-[:HAS_CAPSULE]->(c:Capsule {id, recordId, recordTitle, moonId, question, answerThen,
noteThen, createdAt, opensAt, openedAt, answerNow, rating}). What you knew then (your answer and
the note as it was) stays sealed until the capsule is opened, so it can't be peeked at.
"""
import uuid
from datetime import datetime, timedelta, timezone

from app.db.neo4j_client import neo4j_client
from app.services.ai_service import _plain_text

DAYS = (14, 30, 90)
RATINGS = ("better", "same", "forgot")
NOTE_CHARS = 1500

OWNED_RECORD = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(m:Moon)"
                "-[:HAS_RECORD]->(r:KnowledgeRecord {id: $recordId})")
CAPSULES = "MATCH (:Profile {id: $profileId})-[:HAS_CAPSULE]->(c:Capsule)"
SEALED = ("answerThen", "noteThen")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(moment: datetime) -> str:
    return moment.isoformat().replace("+00:00", "Z")


def view(capsule: dict, now: datetime) -> dict:
    """A capsule as the screen gets it: sealed parts left out until it is opened."""
    out = dict(capsule)
    out["due"] = not out.get("openedAt") and str(out.get("opensAt") or "") <= _iso(now)
    if not out.get("openedAt"):
        for key in SEALED:
            out.pop(key, None)
    return out


def bury(profile_id: str, record_id: str, question: str, answer_then: str, days: int, now: datetime | None = None) -> dict | None:
    now = now or _now()
    with neo4j_client.get_session() as session:
        row = session.run(f"{OWNED_RECORD} RETURN r.title AS title, coalesce(r.summary, '') AS summary, "
                          "coalesce(r.content, '') AS content, m.id AS moonId", profileId=profile_id, recordId=record_id).single()
        if not row:
            return None
        note = (row["summary"].strip() + "\n\n" if row["summary"].strip() else "") + _plain_text(row["content"])
        capsule = {
            "id": uuid.uuid4().hex, "recordId": record_id, "recordTitle": row["title"] or "", "moonId": row["moonId"],
            "question": question.strip(), "answerThen": answer_then.strip(), "noteThen": note.strip()[:NOTE_CHARS],
            "createdAt": _iso(now), "opensAt": _iso(now + timedelta(days=days)),
            "openedAt": None, "answerNow": None, "rating": None,
        }
        session.run("MATCH (p:Profile {id: $profileId}) CREATE (p)-[:HAS_CAPSULE]->(c:Capsule) SET c = $capsule",
                    profileId=profile_id, capsule=capsule)
    return view(capsule, now)


def list_capsules(profile_id: str, now: datetime | None = None) -> list[dict]:
    now = now or _now()
    with neo4j_client.get_session() as session:
        rows = [dict(r["c"]) for r in session.run(f"{CAPSULES} RETURN c ORDER BY c.opensAt", profileId=profile_id)]
    return [view(c, now) for c in rows]


def open_capsule(profile_id: str, capsule_id: str, answer_now: str, now: datetime | None = None) -> dict | str | None:
    """Opens a capsule that has arrived, keeping today's answer (written before seeing the old one).
    'early' when it hasn't arrived, None when there is no such capsule. The note as it is today comes
    along, to set beside the note as it was. Opening again just shows it."""
    now = now or _now()
    with neo4j_client.get_session() as session:
        row = session.run(f"{CAPSULES} WHERE c.id = $id RETURN c", profileId=profile_id, id=capsule_id).single()
        if not row:
            return None
        capsule = dict(row["c"])
        if not capsule.get("openedAt"):
            if str(capsule.get("opensAt") or "") > _iso(now):
                return "early"
            capsule.update(openedAt=_iso(now), answerNow=answer_now.strip())
            session.run(f"{CAPSULES} WHERE c.id = $id SET c.openedAt = $openedAt, c.answerNow = $answerNow",
                        profileId=profile_id, id=capsule_id, openedAt=capsule["openedAt"], answerNow=capsule["answerNow"])
        today = session.run(f"{OWNED_RECORD} RETURN r.title AS title, coalesce(r.summary, '') AS summary, coalesce(r.content, '') AS content",
                            profileId=profile_id, recordId=capsule["recordId"]).single()
    result = view(capsule, now)
    result["noteNow"] = None if not today else (
        (today["summary"].strip() + "\n\n" if today["summary"].strip() else "") + _plain_text(today["content"])).strip()[:NOTE_CHARS]
    return result


def rate(profile_id: str, capsule_id: str, rating: str) -> dict | None:
    """After comparing: better / same / forgot. Only an opened capsule can be rated."""
    with neo4j_client.get_session() as session:
        row = session.run(f"{CAPSULES} WHERE c.id = $id AND c.openedAt IS NOT NULL SET c.rating = $rating RETURN c",
                          profileId=profile_id, id=capsule_id, rating=rating).single()
    return view(dict(row["c"]), _now()) if row else None


def delete(profile_id: str, capsule_id: str) -> bool:
    with neo4j_client.get_session() as session:
        row = session.run(f"{CAPSULES} WHERE c.id = $id DETACH DELETE c RETURN count(*) AS n", profileId=profile_id, id=capsule_id).single()
    return bool(row and row["n"])
