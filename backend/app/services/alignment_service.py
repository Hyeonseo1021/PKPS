"""Planet alignment: when the concept map ties two subjects together (a concept both use, or a
relation between concepts of different subjects), one question that makes you connect them."""
import re

from app.db.neo4j_client import neo4j_client
from app.services.ai_service import AIFormatError, CREATIVE, GRADING, STRING, _json_reply, _object, _retry_format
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
            "question: 질문 한두 문장(답이 한두 문장으로 나올 만큼 구체적으로), answer: 모범 답, 핵심만 담은 두 문장 이내(일반론이나 덧붙이는 말 없이), hint: 답을 떠올리게 하는 짧은 힌트 한 문장. 확실하지 않은 사실은 지어내지 마라.\n"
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


VERDICTS = ("good", "partly", "no")


def grade(question_text: str, expected: str, given: str) -> dict:
    """An open question that ties two subjects: the learner's answer is right when it makes the
    connection the model answer makes, in any words and with less detail. Partly right counts."""
    if not _clean(given, 10):
        return {"correct": False, "verdict": "no", "reason": "답이 비어 있어요."}
    messages = [
        {"role": "system", "content": (
            "너는 두 과목을 잇는 서술형 질문을 채점한다. 학습자의 답이 모범 답과 같은 연결(두 과목이 어떻게 이어지는지)을 "
            "말하면 good이다. 표현이 달라도, 더 짧거나 세부가 빠져도 핵심 연결이 맞으면 good이다. 방향은 맞지만 연결이 흐리거나 "
            "한쪽 과목만 말했으면 partly, 연결이 틀렸거나 엉뚱하면 no다. 너그럽게 채점하라. 오직 JSON으로만 답한다."
        )},
        {"role": "user", "content": (
            f"질문: {question_text}\n모범 답: {expected}\n학습자의 답: {given[:1500]}\n\n"
            "verdict: good / partly / no 중 하나, reason: 잘한 점이나 빠진 점을 한국어 한 문장으로.\n"
            '형식: {"verdict": "good", "reason": "..."}'
        )},
    ]
    schema = _object(verdict={"type": "string", "enum": list(VERDICTS)}, reason=STRING)
    error = "관측소가 채점 결과를 올바른 형식으로 보내지 않았어요. 잠시 뒤 다시 시도해 주세요."

    def attempt():
        data = _json_reply(messages, error, GRADING, schema)
        verdict = str(data.get("verdict") or "").strip().lower() if isinstance(data, dict) else ""
        if verdict not in VERDICTS:
            raise AIFormatError(error)
        return {"correct": verdict != "no", "verdict": verdict, "reason": _clean(data.get("reason"), 300)}
    return _retry_format(attempt)
