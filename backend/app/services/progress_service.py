"""Daily progress per subject, so the stats screen can show how understanding changes.

Notes only keep their current understanding, so once a day (refreshed every 10 minutes
while the backend runs, the last value of the day stays) each planet's average
understanding, note count and mastered count is saved as a ProgressDay of the profile.
"""
from app.db.neo4j_client import neo4j_client
from app.services.srs import local_today

MASTERED_STAGE = 4

_SNAPSHOT = """
MATCH (profile:Profile)-[:OWNS]->(p:Planet)
OPTIONAL MATCH (p)-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord)
WHERE coalesce(r.sourceType, '') <> 'Memo'
WITH profile, p, collect(r) AS notes
WHERE size(notes) > 0
MERGE (profile)-[:HAS_PROGRESS]->(s:ProgressDay {date: $date, planetId: p.id})
SET s.understanding = toInteger(round(reduce(total = 0.0, n IN notes | total + coalesce(n.understandingLevel, 0)) / size(notes))),
    s.notes = size(notes),
    s.mastered = size([n IN notes WHERE coalesce(n.reviewStage, 0) >= $mastered])
RETURN count(s) AS written
"""


def snapshot_progress(today: str | None = None) -> int:
    with neo4j_client.get_session() as session:
        row = session.run(_SNAPSHOT, date=today or local_today(), mastered=MASTERED_STAGE).single()
        return row["written"] if row else 0


def progress(profile_id: str, since: str) -> dict[str, list[dict]]:
    """Points by planet id, oldest first."""
    query = """
    MATCH (:Profile {id: $profileId})-[:HAS_PROGRESS]->(s:ProgressDay)
    WHERE s.date >= $since
    RETURN s ORDER BY s.date
    """
    result: dict[str, list[dict]] = {}
    with neo4j_client.get_session() as session:
        for row in session.run(query, profileId=profile_id, since=since):
            point = dict(row["s"])
            result.setdefault(point.pop("planetId"), []).append(point)
    return result
