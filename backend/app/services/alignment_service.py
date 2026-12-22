"""Planet alignment: when the concept map ties two subjects together (a concept both use, or a
relation between concepts of different subjects), one question that makes you connect them."""
import re

from app.db.neo4j_client import neo4j_client
from app.services.ai_service import AIFormatError, CREATIVE, STRING, _json_reply, _object, _retry_format, grade_short_answer
from app.services.concept_service import relation_prompt

PLANETS = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet) WHERE p.id IN [$a, $b] "
           "RETURN p.id AS id, p.name AS name")


def _clean(text, limit: int) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()[:limit]


def bridge_text(concept_a: dict, concept_b: dict | None, kind: str | None) -> str:
    """The tie between the two subjects, in words for the prompt."""
    def described(c: dict) -> str:
        return f"'{c['name']}'" + (f"({c['description']})" if c.get("description") else "")
    if not concept_b:
        return f"두 과목이 모두 {described(concept_a)} 개념을 쓴다"
    return f"{described(concept_a)}와 {described(concept_b)} 사이 관계: " + relation_prompt({"from": concept_a["name"], "to": concept_b["name"], "kind": kind or "related"})


def question(profile_id: str, planet_a: str, planet_b: str, concept_a: dict, concept_b: dict | None, kind: str | None) -> dict | None:
    with neo4j_client.get_session() as session:
        names = {r["id"]: r["name"] for r in session.run(PLANETS, profileId=profile_id, a=planet_a, b=planet_b)}
    if planet_a not in names or planet_b not in names or planet_a == planet_b:
        return None
    bridge = bridge_text(concept_a, concept_b, kind)
    messages = [
        {"role": "system", "content": "너는 우주 관측소다. 두 행성(과목)이 한 줄로 늘어선 순간, 두 과목을 잇는 질문을 하나 낸다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"과목 A: {names[planet_a]}\n과목 B: {names[planet_b]}\n둘을 잇는 고리: {bridge}\n\n"
            "이 고리를 통해 두 과목을 함께 생각해야 답할 수 있는 질문을 한국어로 하나 만들어라. 한 과목만 알아도 답할 수 있는 질문은 안 된다. "
            "question: 질문 한두 문장, answer: 모범 답 두세 문장, hint: 답을 떠올리게 하는 짧은 힌트 한 문장. 확실하지 않은 사실은 지어내지 마라.\n"
            '형식: {"question": "...", "answer": "...", "hint": "..."}'
        )},
    ]
    schema = _object(question=STRING, answer=STRING, hint=STRING)

    def attempt():
        data = _json_reply(messages, "행성 직렬 질문 형식 오류", CREATIVE, schema)
        if not isinstance(data, dict) or not _clean(data.get("question"), 400) or not _clean(data.get("answer"), 800):
            raise AIFormatError("관측소가 질문을 올바른 형식으로 보내지 않았어요. 잠시 뒤 다시 시도해 주세요.")
        return {"question": _clean(data["question"], 400), "answer": _clean(data["answer"], 800), "hint": _clean(data.get("hint"), 200),
                "planets": [names[planet_a], names[planet_b]], "bridge": bridge}
    return _retry_format(attempt)


def grade(question_text: str, expected: str, given: str) -> dict:
    return grade_short_answer(question_text, expected, given)
