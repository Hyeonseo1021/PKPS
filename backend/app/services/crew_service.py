"""Training robot repair: a training robot that learned one of the learner's notes explains it
back, with one or two plausible misconceptions slipped in as malfunctions. The learner finds the wrong sentences and fixes them.

Lessons are kept in memory only (the answers never go to the screen before grading); a
restart simply drops lessons in progress.
"""
import random
import re
import threading
import time
import uuid

from app.core.languages import DEFAULT_LANGUAGE, language_name, normalize_language
from app.db.neo4j_client import neo4j_client
from app.services import achievement_service, concept_service
from app.services.ai_service import AIServiceError, STRING, STRUCTURED, _array_of, _json_reply, _object, _plain_text

MIN_SENTENCES, MAX_SENTENCES = 4, 7
MAX_LESSONS = 40
LESSON_TTL = 3 * 60 * 60

RECORD = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(m:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord {id: $id}) "
          "RETURN r.id AS id, r.title AS title, coalesce(r.content, r.summary, '') AS text, "
          "m.id AS moonId, m.name AS moon, p.id AS planetId, p.name AS planet, p.language AS language")
MOON_RECORDS = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(m:Moon {id: $moonId})-[:HAS_RECORD]->(r:KnowledgeRecord) "
                "WHERE coalesce(r.sourceType, '') <> 'Memo' "
                "RETURN r.id AS id, coalesce(r.understandingLevel, 0) AS understanding")

BOOLEAN = {"type": "boolean"}

_lessons: dict[str, dict] = {}
_lock = threading.Lock()


def _keep(lesson: dict) -> str:
    lesson_id = uuid.uuid4().hex
    now = time.time()
    with _lock:
        for key in [k for k, v in _lessons.items() if now - v["at"] > LESSON_TTL]:
            _lessons.pop(key, None)
        while len(_lessons) >= MAX_LESSONS:
            _lessons.pop(min(_lessons, key=lambda k: _lessons[k]["at"]))
        _lessons[lesson_id] = {**lesson, "at": now}
    return lesson_id


def _lesson(profile_id: str, lesson_id: str) -> dict | None:
    with _lock:
        lesson = _lessons.get(lesson_id)
    return lesson if lesson and lesson["profileId"] == profile_id else None


def pick_record(profile_id: str, moon_id: str, rand=random.random) -> str | None:
    """A note of the moon to teach, the less understood the likelier."""
    with neo4j_client.get_session() as session:
        rows = [dict(r) for r in session.run(MOON_RECORDS, profileId=profile_id, moonId=moon_id)]
    if not rows:
        return None
    weights = [1 + (100 - max(0, min(100, int(r["understanding"])))) / 25 for r in rows]
    point = rand() * sum(weights)
    for row, weight in zip(rows, weights):
        point -= weight
        if point <= 0:
            return row["id"]
    return rows[-1]["id"]


def load_record(profile_id: str, record_id: str) -> dict | None:
    with neo4j_client.get_session() as session:
        row = session.run(RECORD, profileId=profile_id, id=record_id).single()
    if not row:
        return None
    record = dict(row)
    record["text"] = _plain_text(record["text"] or "")[:4000]
    record["language"] = normalize_language(record["language"])
    return record


def confusions(profile_id: str, record_id: str) -> list[str]:
    """Pairs from the concept map that are easy to mix up: good places for a misconception."""
    try:
        relations = concept_service.relations_of_record(profile_id, record_id)
    except Exception:
        return []
    pairs = [f"{r['from']} ↔ {r['to']}" for r in relations if r.get("kind") == "contrasts"]
    pairs += [concept_service.relation_prompt(r) for r in relations if r.get("kind") in ("prerequisite", "is_a", "part_of")]
    return pairs[:6]


def _sentence(text) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()[:400]


def clean_lesson(data) -> list[dict] | None:
    """The model's sentences, kept only if the lesson is usable: 4~7 sentences and 1~2 of them
    wrong, each wrong one with what is right and why. Extra wrong ones are dropped."""
    if isinstance(data, dict):
        data = data.get("sentences")
    if not isinstance(data, list):
        return None
    sentences, wrong = [], 0
    for item in data:
        if not isinstance(item, dict):
            continue
        text = _sentence(item.get("text"))
        if not text or any(s["text"] == text for s in sentences):
            continue
        is_wrong = item.get("wrong") is True
        fix, why = _sentence(item.get("fix")), _sentence(item.get("why"))
        if is_wrong and (wrong >= 2 or not fix):
            continue
        wrong += is_wrong
        sentences.append({"text": text, "wrong": is_wrong, "fix": fix if is_wrong else "", "why": why if is_wrong else ""})
        if len(sentences) == MAX_SENTENCES:
            break
    if len(sentences) < MIN_SENTENCES or wrong == 0:
        return None
    return sentences


def write_lesson(record: dict, mixups: list[str]) -> list[dict]:
    language = record["language"]
    lang_rule = "" if language == DEFAULT_LANGUAGE else (
        f" 학습 언어가 {language_name(language)}이므로 text와 fix는 {language_name(language)}로, why는 한국어로 써라.")
    schema = _array_of(_object(text=STRING, wrong=BOOLEAN, fix=STRING, why=STRING), "sentences")
    messages = [
        {"role": "system", "content": "너는 우주선의 훈련 로봇이다. 학습자의 노트를 학습해서 다시 설명한다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"과목: {record['planet']} / 주제: {record['moon']}\n노트 제목: {record['title']}\n노트 내용:\n{record['text'] or record['title']}\n\n"
            + (f"이 노트와 이어진 개념 관계(헷갈리기 쉬운 곳): {'; '.join(mixups)}\n" if mixups else "")
            + f"이 노트 내용을 {MIN_SENTENCES + 1}~{MAX_SENTENCES - 1}개의 짧은 문장으로 차례대로 설명하라. 그중 정확히 1개나 2개 문장에는 "
            "실제 학습자가 저지를 법한 그럴듯한 오개념을 넣어라(반대로 말하기, 비슷한 개념과 바꾸기, 조건 빼먹기, 원인과 결과 뒤집기). "
            "티 나게 엉뚱하거나 말투로 들키면 안 된다. 나머지 문장은 노트 내용에 맞게 정확해야 하고, 노트에 없는 사실은 지어내지 마라. "
            "각 문장: text 문장, wrong 틀린 문장이면 true, fix 틀린 문장이면 바르게 고친 문장(맞는 문장은 빈 문자열), "
            f"why 틀린 문장이면 무엇이 왜 틀렸는지 한 문장(맞는 문장은 빈 문자열).{lang_rule}\n"
            '형식: {"sentences": [{"text": "...", "wrong": false, "fix": "", "why": ""}]}'
        )},
    ]
    for _ in range(2):
        try:
            sentences = clean_lesson(_json_reply(messages, "훈련 로봇 출력 형식 오류", STRUCTURED, schema))
        except AIServiceError:
            sentences = None
        if sentences:
            return sentences
    raise AIServiceError("훈련 로봇이 출력을 준비하지 못했어요. 잠시 뒤 다시 시도해 주세요.")


def start(profile_id: str, record_id: str | None, moon_id: str | None) -> dict | None:
    if not record_id and moon_id:
        record_id = pick_record(profile_id, moon_id)
    record = load_record(profile_id, record_id) if record_id else None
    if not record:
        return None
    sentences = write_lesson(record, confusions(profile_id, record["id"]))
    lesson_id = _keep({"profileId": profile_id, "record": record, "sentences": sentences})
    return {
        "lessonId": lesson_id, "recordId": record["id"], "title": record["title"], "moonId": record["moonId"],
        "moon": record["moon"], "planetId": record["planetId"], "language": record["language"],
        "sentences": [s["text"] for s in sentences], "errors": sum(s["wrong"] for s in sentences),
    }


def judge_fixes(record: dict, pairs: list[dict]) -> list[dict]:
    """Whether each of the learner's fixes says what the right sentence says: good / partly / no."""
    if not pairs:
        return []
    schema = _array_of(_object(verdict=STRING, comment=STRING), "results")
    listing = "\n".join(f"{i + 1}. 틀린 문장: {p['text']}\n   바른 문장: {p['fix']}\n   학습자가 고친 것: {p['given'] or '(비어 있음)'}"
                        for i, p in enumerate(pairs))
    messages = [
        {"role": "system", "content": "너는 우주선의 정비 감독관이다. 학습자가 훈련 로봇의 틀린 문장을 제대로 고쳤는지 본다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"노트 제목: {record['title']}\n{listing}\n\n"
            "각 항목마다 verdict(good: 핵심을 바르게 고침, partly: 방향은 맞지만 빠지거나 흐림, no: 틀렸거나 비어 있음)와 "
            "comment(한국어 한 문장, 무엇이 맞고 무엇이 빠졌는지)를 순서대로 써라. 표현이 달라도 뜻이 맞으면 good이다.\n"
            '형식: {"results": [{"verdict": "good", "comment": "..."}]}'
        )},
    ]
    try:
        data = _json_reply(messages, "교정 판정 형식 오류", STRUCTURED, schema)
    except AIServiceError:
        data = None
    results = data.get("results") if isinstance(data, dict) else data
    out = []
    for i, pair in enumerate(pairs):
        item = results[i] if isinstance(results, list) and i < len(results) and isinstance(results[i], dict) else {}
        verdict = item.get("verdict") if item.get("verdict") in ("good", "partly", "no") else None
        if not pair["given"].strip():
            verdict = "no"
        out.append({"verdict": verdict or "unknown", "comment": _sentence(item.get("comment")) or ("고친 문장을 적지 않았어요." if not pair["given"].strip() else "")})
    return out


def score(sentences: list[dict], marks: dict[int, str], verdicts: dict[int, str]) -> dict:
    """Caught / missed / false alarms, and whether the lesson counts as passed: every wrong
    sentence caught, no more than one right sentence accused, and the fixes at least partly right."""
    wrong = [i for i, s in enumerate(sentences) if s["wrong"]]
    caught = [i for i in wrong if i in marks]
    false_alarms = [i for i in marks if 0 <= i < len(sentences) and not sentences[i]["wrong"]]
    fixed = [i for i in caught if verdicts.get(i) in ("good", "partly", "unknown")]
    passed = len(caught) == len(wrong) and len(false_alarms) <= 1 and len(fixed) == len(caught)
    points = len(caught) * 2 + sum(1 for i in caught if verdicts.get(i) == "good") - len(false_alarms)
    return {"caught": len(caught), "errors": len(wrong), "falseAlarms": len(false_alarms), "passed": passed, "points": max(0, points)}


def grade(profile_id: str, lesson_id: str, marks: list[dict]) -> dict | None:
    lesson = _lesson(profile_id, lesson_id)
    if not lesson:
        return None
    sentences = lesson["sentences"]
    marked = {int(m["index"]): str(m.get("fix") or "")[:400] for m in marks if 0 <= int(m["index"]) < len(sentences)}
    caught = [i for i in sorted(marked) if sentences[i]["wrong"]]
    judged = judge_fixes(lesson["record"], [{"text": sentences[i]["text"], "fix": sentences[i]["fix"], "given": marked[i]} for i in caught])
    verdicts = {i: j["verdict"] for i, j in zip(caught, judged)}
    comments = {i: j["comment"] for i, j in zip(caught, judged)}
    result = score(sentences, marked, verdicts)
    with _lock:
        _lessons.pop(lesson_id, None)
    # The robot's points live on the profile (medals, backups).
    try:
        saved = achievement_service.count(profile_id, "crewPoints", result["points"])
        total = saved["crewPoints"] if saved else None
    except Exception:
        total = None
    return {
        **result,
        "crewPoints": total,
        "recordId": lesson["record"]["id"],
        "sentences": [{
            "text": s["text"], "wrong": s["wrong"], "fix": s["fix"], "why": s["why"],
            "marked": i in marked, "given": marked.get(i, ""), "verdict": verdicts.get(i), "comment": comments.get(i, ""),
        } for i, s in enumerate(sentences)],
    }
