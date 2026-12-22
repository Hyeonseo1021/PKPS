"""Docking: the steps of a process in a note (a procedure, an order of operations, a chain of
cause and effect), to be docked in the right order. The model finds the steps once per version of
the note; they are kept on the note (dockingSteps, dockingKey) until its text changes. A note with
no process is remembered too (an empty list), so it isn't asked about again."""
import hashlib
import json
import re

from app.core.languages import DEFAULT_LANGUAGE, language_name, normalize_language
from app.db.neo4j_client import neo4j_client
from app.services.ai_service import AIServiceError, STRING, STRUCTURED, STRINGS, _json_reply, _object, _plain_text

MIN_STEPS, MAX_STEPS = 4, 7
MAX_TRIES = 3

RECORD = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(m:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord {id: $id}) "
          "RETURN r.id AS id, r.title AS title, coalesce(r.summary, '') AS summary, coalesce(r.content, '') AS content, "
          "r.dockingSteps AS steps, r.dockingKey AS key, r.dockingProcess AS process, p.language AS language, m.id AS moonId")
MOON_RECORDS = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(:Moon {id: $moonId})-[:HAS_RECORD]->(r:KnowledgeRecord) "
                "WHERE coalesce(r.sourceType, '') <> 'Memo' "
                "RETURN r.id AS id ORDER BY CASE WHEN r.dockingSteps IS NOT NULL AND r.dockingSteps <> '[]' THEN 0 ELSE 1 END, "
                "coalesce(r.understandingLevel, 0)")


def text_key(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:16]


def clean_steps(data) -> tuple[str, list[str]]:
    """The process name and its steps, if there are 4~7 distinct short ones; otherwise no steps."""
    if not isinstance(data, dict):
        return "", []
    process = re.sub(r"\s+", " ", str(data.get("process") or "")).strip()[:80]
    steps: list[str] = []
    for item in data.get("steps") or []:
        step = re.sub(r"^\s*(\d+[.)]|[-*•])\s*", "", re.sub(r"\s+", " ", str(item or ""))).strip()[:100]
        if step and step not in steps:
            steps.append(step)
    steps = steps[:MAX_STEPS]
    return (process, steps) if len(steps) >= MIN_STEPS else ("", [])


def find_steps(title: str, text: str, language: str) -> tuple[str, list[str]]:
    lang_rule = "" if language == DEFAULT_LANGUAGE else f" 단계는 {language_name(language)}로 써라."
    schema = _object(process=STRING, steps=STRINGS)
    messages = [
        {"role": "system", "content": "너는 우주선 도킹 관제사다. 노트에서 순서가 있는 과정을 찾아 단계로 나눈다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"노트 제목: {title}\n노트 내용:\n{text}\n\n"
            f"이 노트에 순서가 분명한 과정(절차, 계산 순서, 알고리즘 단계, 원인에서 결과로 이어지는 흐름, 역사적 순서)이 있으면 "
            f"{MIN_STEPS}~{MAX_STEPS}단계로 나눠 올바른 순서대로 써라. 각 단계는 짧은 한 문장(40자 안팎)이고, 단계끼리 내용이 겹치지 않아야 한다. "
            "순서를 바꿔도 말이 되는 나열(특징 목록 등)은 과정이 아니다. 노트에 없는 단계는 지어내지 마라. "
            f"process에는 과정의 이름을 쓴다. 순서 있는 과정이 없으면 process는 빈 문자열, steps는 빈 배열로 답하라.{lang_rule}\n"
            '형식: {"process": "...", "steps": ["...", "..."]}'
        )},
    ]
    return clean_steps(_json_reply(messages, "도킹 단계 형식 오류", STRUCTURED, schema))


def steps_for_record(profile_id: str, record_id: str) -> dict | None:
    """{recordId, title, moonId, process, steps} with steps in the right order (empty: no process).
    None when the note isn't there."""
    with neo4j_client.get_session() as session:
        row = session.run(RECORD, profileId=profile_id, id=record_id).single()
    if not row:
        return None
    text = ((row["summary"].strip() + "\n\n") if row["summary"].strip() else "") + _plain_text(row["content"])
    text = text.strip()[:4000]
    key = text_key(text)
    if row["key"] == key and row["steps"] is not None:
        try:
            steps = json.loads(row["steps"])
        except ValueError:
            steps = None
        if isinstance(steps, list):
            return {"recordId": row["id"], "title": row["title"], "moonId": row["moonId"], "process": row["process"] or "", "steps": steps}
    process, steps = find_steps(row["title"] or "", text or row["title"] or "", normalize_language(row["language"]))
    with neo4j_client.get_session() as session:
        session.run("MATCH (r:KnowledgeRecord {id: $id}) SET r.dockingSteps = $steps, r.dockingKey = $key, r.dockingProcess = $process",
                    id=record_id, steps=json.dumps(steps, ensure_ascii=False), key=key, process=process)
    return {"recordId": row["id"], "title": row["title"], "moonId": row["moonId"], "process": process, "steps": steps}


def mission(profile_id: str, record_id: str | None, moon_id: str | None) -> dict | None:
    """Steps to dock: from the given note, or from the moon's notes (ones known to have a process
    first, then the least understood), trying a few until one has a process."""
    if record_id:
        return steps_for_record(profile_id, record_id)
    with neo4j_client.get_session() as session:
        ids = [r["id"] for r in session.run(MOON_RECORDS, profileId=profile_id, moonId=moon_id)]
    if not ids:
        return None
    last = None
    for record in ids[:MAX_TRIES]:
        try:
            last = steps_for_record(profile_id, record)
        except AIServiceError:
            continue
        if last and last["steps"]:
            return last
    if last is None:
        raise AIServiceError("도킹 관제사가 단계를 찾지 못했어요. 잠시 뒤 다시 시도해 주세요.")
    return last
