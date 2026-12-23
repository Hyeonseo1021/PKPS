"""Exam mode: a subject (planet) with an exam date keeps every review before the exam.

Setting the date moves notes and glossary cards whose next review would come after the
exam onto the days before it, spread evenly and weakest first (srs.exam_plan). Until the
exam, later reviews are capped to the day before it (srs.cap_for_exam).
"""
from app.db.neo4j_client import neo4j_client
from app.services.srs import exam_plan, local_today

PLANET = "(:Profile {id: $profileId})-[:OWNS]->(p:Planet {id: $planetId})"
# Moving a review remembers where it was (kept when the exam date is only changed), so clearing the exam can put it back.
MOVE = ("SET {x}.preExamReview = CASE WHEN {x}.examReview IS NOT NULL AND {x}.examReview = {x}.nextReviewDate "
        "THEN {x}.preExamReview ELSE {x}.nextReviewDate END, {x}.examReview = row.date, {x}.nextReviewDate = row.date")


def _items(session, profile_id: str, planet_id: str) -> list[dict]:
    notes = session.run(
        f"MATCH {PLANET}-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord) "
        "WHERE coalesce(r.sourceType, '') <> 'Memo' "
        "RETURN r.id AS id, r.nextReviewDate AS nextReviewDate, r.understandingLevel AS understanding",
        profileId=profile_id, planetId=planet_id)
    terms = session.run(
        f"MATCH {PLANET}-[:HAS_TERM]->(t:Term) RETURN t.id AS id, t.nextReviewDate AS nextReviewDate, t.easeFactor AS ease",
        profileId=profile_id, planetId=planet_id)
    items = [{"id": row["id"], "kind": "record", "nextReviewDate": row["nextReviewDate"],
              "weakness": 100 - (row["understanding"] if row["understanding"] is not None else 50)} for row in notes]
    items += [{"id": row["id"], "kind": "term", "nextReviewDate": row["nextReviewDate"],
               "weakness": (3.0 - (row["ease"] if row["ease"] is not None else 2.5)) * 100} for row in terms]
    return items


def set_exam(profile_id: str, planet_id: str, exam_date: str | None, exam_name: str | None, today: str | None = None) -> dict | None:
    """Saves (or clears) the exam and pulls later reviews before it. None when the planet isn't found."""
    today = today or local_today()
    with neo4j_client.get_session() as session:
        found = session.run(
            f"MATCH {PLANET} SET p.examDate = $examDate, p.examName = $examName RETURN p.id AS id",
            profileId=profile_id, planetId=planet_id, examDate=exam_date, examName=(exam_name or None) if exam_date else None,
        ).single()
        if not found:
            return None
        if not exam_date:
            # Reviews the exam pulled forward go back to their own day, unless they were done since.
            for match in (f"MATCH {PLANET}-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(x:KnowledgeRecord)", f"MATCH {PLANET}-[:HAS_TERM]->(x:Term)"):
                session.run(match + " WHERE x.examReview IS NOT NULL "
                            "SET x.nextReviewDate = CASE WHEN x.nextReviewDate = x.examReview AND x.preExamReview > $today "
                            "THEN x.preExamReview ELSE x.nextReviewDate END REMOVE x.examReview, x.preExamReview",
                            profileId=profile_id, planetId=planet_id, today=today).consume()
            return {"moved": 0}
        items = _items(session, profile_id, planet_id)
        plan = exam_plan(items, exam_date, today)
        kinds = {item["id"]: item["kind"] for item in items}
        records = [{"id": i, "date": d} for i, d in plan.items() if kinds[i] == "record"]
        terms = [{"id": i, "date": d} for i, d in plan.items() if kinds[i] == "term"]
        if records:
            session.run(f"UNWIND $rows AS row MATCH {PLANET}-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord {{id: row.id}}) "
                        + MOVE.format(x="r"), profileId=profile_id, planetId=planet_id, rows=records).consume()
        if terms:
            session.run(f"UNWIND $rows AS row MATCH {PLANET}-[:HAS_TERM]->(t:Term {{id: row.id}}) "
                        + MOVE.format(x="t"), profileId=profile_id, planetId=planet_id, rows=terms).consume()
        return {"moved": len(plan)}
