"""The expression notebook: every "awkward → natural" correction the AI gave on a study-language
planet, gathered from alien calls (the feedback's '표현 교정:' lines) and presentation practice
(the review's corrections), newest first, each kept once."""
import json
import re

from app.db.neo4j_client import neo4j_client

MARKER = "표현 교정"
ARROW = re.compile(r"\s*(?:→|->|=>|⇒)\s*")
BULLET = re.compile(r"^\s*(?:[-*•·]|\d+[.)])\s*")
QUOTES = "\"'“”‘’`「」『』"
MAX_ITEMS = 300


def _clean(text: str) -> str:
    return text.strip().strip(QUOTES).strip().rstrip(",;").strip().strip(QUOTES).strip()


def parse_correction(line: str) -> dict | None:
    """'원래 표현 → 자연스러운 표현 (설명)' as {wrong, right, note}; None when it isn't one."""
    parts = ARROW.split(BULLET.sub("", line.strip()), maxsplit=1)
    if len(parts) != 2:
        return None
    wrong, right = _clean(parts[0]), parts[1].strip()
    note = ""
    explained = re.match(r"^(.*?)\s*[(（]([^()（）]*)[)）]\s*$", right)
    if explained and explained.group(1).strip():
        right, note = explained.group(1), explained.group(2).strip()
    else:
        # "natural one - why" / "natural one: why" after a quoted expression
        quoted = re.match(r"^([\"“'‘].+?[\"”'’])\s*[-–—:]\s*(.+)$", right)
        if quoted:
            right, note = quoted.group(1), quoted.group(2).strip()
    right = _clean(right)
    if not wrong or not right or wrong.lower() == right.lower() or len(wrong) > 300 or len(right) > 300:
        return None
    return {"wrong": wrong, "right": right, "note": note}


def corrections_in_feedback(feedback: str | None) -> list[dict]:
    """The corrections after the '표현 교정:' line of an alien call's feedback."""
    text = feedback or ""
    at = text.find(MARKER)
    if at < 0:
        return []
    section = text[at + len(MARKER):].lstrip(" :：")
    found = []
    for line in re.split(r"[\n;]", section):
        item = parse_correction(line)
        if item:
            found.append(item)
    return found


def _talk_corrections(review: str | None) -> list[dict]:
    try:
        data = json.loads(review or "{}")
    except ValueError:
        return []
    items = data.get("corrections") if isinstance(data, dict) else None
    if not isinstance(items, list):
        return []
    return [c for c in (parse_correction(x) for x in items if isinstance(x, str)) if c]


def gather(calls: list[dict], talks: list[dict]) -> list[dict]:
    """All corrections, newest first; the same correction twice is kept once (its newest)."""
    items = []
    for call in calls:
        for i, c in enumerate(corrections_in_feedback(call.get("feedback"))):
            items.append({**c, "id": f"call-{call['id']}-{i}", "source": "call", "date": call.get("date") or "",
                          "topic": call.get("topic") or ""})
    for talk in talks:
        for i, c in enumerate(_talk_corrections(talk.get("review"))):
            items.append({**c, "id": f"talk-{talk['id']}-{i}", "source": "talk", "date": talk.get("date") or "",
                          "topic": talk.get("topic") or ""})
    items.sort(key=lambda item: item["date"], reverse=True)
    seen, unique = set(), []
    for item in items:
        key = (item["wrong"].lower(), item["right"].lower())
        if key not in seen:
            seen.add(key)
            unique.append(item)
    return unique[:MAX_ITEMS]


def expressions(profile_id: str, planet_id: str) -> list[dict]:
    calls_query = (
        "MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet {id: $planetId})-[:HAS_MOON]->(m:Moon)-[:HAS_ENCOUNTER_LOG]->(log:EncounterLog) "
        "WHERE log.aiFeedback CONTAINS $marker "
        "OPTIONAL MATCH (m)-[:HAS_RECORD]->(r:KnowledgeRecord {id: log.recordId}) "
        "RETURN log.id AS id, log.date AS date, log.aiFeedback AS feedback, coalesce(r.title, m.name) AS topic"
    )
    records_query = (
        "MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet {id: $planetId})-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord) "
        "RETURN r.id AS id"
    )
    talks_query = (
        "MATCH (:Profile {id: $profileId})-[:HAS_TALK]->(t:TalkLog) WHERE t.review CONTAINS 'corrections' "
        "RETURN t.id AS id, t.createdAt AS date, t.title AS topic, t.review AS review, t.recordIds AS recordIds"
    )
    with neo4j_client.get_session() as session:
        calls = [dict(row) for row in session.run(calls_query, profileId=profile_id, planetId=planet_id, marker=MARKER)]
        planet_records = {row["id"] for row in session.run(records_query, profileId=profile_id, planetId=planet_id)}
        talks = [dict(row) for row in session.run(talks_query, profileId=profile_id)]
    # A talk belongs to the planet whose records it was about.
    talks = [t for t in talks if planet_records & set(t.get("recordIds") or [])]
    return gather(calls, talks)
