"""Space radio: today's review read aloud like a short radio show. For each note, the model writes
a spoken recap, one question and its answer, once per version of the note; they are kept on the
note (radioJson, radioKey) until its text changes. The screen strings segments together and speaks
them with the computer's voices."""
import hashlib
import json
import re

from app.core.config import settings
from app.core.languages import DEFAULT_LANGUAGE, language_name, normalize_language
from app.db.neo4j_client import neo4j_client
from app.services.ai_service import AIFormatError, STRING, STRINGS, STRUCTURED, _json_reply, _object, _plain_text, _retry_format

RECORD = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(m:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord {id: $id}) "
          "RETURN r.id AS id, r.title AS title, coalesce(r.summary, '') AS summary, coalesce(r.content, '') AS content, "
          "r.radioJson AS cached, r.radioKey AS key, p.name AS planet, p.language AS language, m.name AS moon")
SAVE = "MATCH (r:KnowledgeRecord {id: $id}) SET r.radioJson = $json, r.radioKey = $key"


def text_key(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:16]


def _spoken(text) -> str:
    """One line fit to be read aloud: no markdown marks, no runs of spaces."""
    text = re.sub(r"[*#`_>|]+", " ", str(text or ""))
    return re.sub(r"\s+", " ", text).strip()[:400]


def clean_segment(data) -> dict | None:
    if not isinstance(data, dict):
        return None
    recap = [line for line in (_spoken(x) for x in (data.get("recap") or [])[:4]) if line]
    question, answer = _spoken(data.get("question")), _spoken(data.get("answer"))
    if not recap or not question or not answer:
        return None
    return {"recap": recap, "question": question, "answer": answer}


def write_segment(record: dict, text: str) -> dict:
    language = normalize_language(record.get("language"))
    lang_rule = "" if language == DEFAULT_LANGUAGE else (
        f" 이 노트는 {language_name(language)} 공부다. 설명은 한국어로 하되, 예문이나 표현은 {language_name(language)} 원문 그대로 둬라.")
    messages = [
        {"role": "system", "content": "너는 학습자의 노트를 짧은 라디오 복습 코너로 읽어 주는 진행자다. 귀로만 들어도 이해되게 쓴다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"과목: {record['planet']} / 주제: {record['moon']}\n노트 제목: {record['title']}\n노트 내용:\n{text[:settings.AI_NOTE_CHARS]}\n\n"
            "이 노트의 핵심을 라디오로 들려줄 원고를 써라. 노트에 없는 사실은 지어내지 마라. "
            "표, 기호, 괄호, 마크다운 없이 소리 내어 읽기 좋은 한국어 존댓말 문장으로 써라.\n"
            "recap: 핵심을 짚는 짧은 문장 2~3개, question: 듣는 사람이 속으로 답해 볼 짧은 질문 한 문장, "
            f"answer: 그 질문의 답 한두 문장.{lang_rule}\n"
            '형식: {"recap": ["...", "..."], "question": "...", "answer": "..."}'
        )},
    ]
    error = "라디오 원고를 올바른 형식으로 받지 못했어요. 잠시 뒤 다시 시도해 주세요."

    def attempt():
        segment = clean_segment(_json_reply(messages, error, STRUCTURED, _object(recap=STRINGS, question=STRING, answer=STRING)))
        if not segment:
            raise AIFormatError(error)
        return segment
    return _retry_format(attempt)


def segment(profile_id: str, record_id: str) -> dict | None:
    """The note's radio segment: kept one if the note hasn't changed, else a new one."""
    with neo4j_client.get_session() as session:
        row = session.run(RECORD, profileId=profile_id, id=record_id).single()
    if not row:
        return None
    record = dict(row)
    text = _plain_text(f"{record['summary']}\n{record['content']}").strip() or record["title"]
    key = text_key(f"{record['title']}\n{text}")
    cached = None
    if record.get("cached") and record.get("key") == key:
        try:
            cached = clean_segment(json.loads(record["cached"]))
        except ValueError:
            cached = None
    if cached:
        result = cached
    else:
        result = write_segment(record, text)
        with neo4j_client.get_session() as session:
            session.run(SAVE, id=record_id, json=json.dumps(result, ensure_ascii=False), key=key).consume()
    return {"recordId": record_id, "title": record["title"], "planet": record["planet"], "moon": record["moon"],
            "language": normalize_language(record.get("language")), **result}
