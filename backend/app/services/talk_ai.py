"""AI parts of presentation practice: an outline, audience questions and the overall review."""
from app.core.languages import DEFAULT_LANGUAGE, language_name, normalize_language
from app.services import ai_service
from app.services.ai_service import CREATIVE, GRADING, STRING, STRINGS, STRUCTURED, AIFormatError, _object, _retry_format, _unwrap

AUDIENCES = {
    "peer": "같은 수업을 듣는 친구들",
    "professor": "이 분야 전공 교수님",
    "beginner": "이 분야를 처음 접하는 사람들",
    "interviewer": "면접관",
}
MATERIAL_CHARS = 3_500  # material and transcript each: together they must fit the local model's context


def _speak_rule(language: str) -> str:
    language = normalize_language(language)
    return "" if language == DEFAULT_LANGUAGE else f" 발표자는 {language_name(language)}로 발표를 연습 중이다."


def _json_reply(messages: list, error: str, temperature: float = STRUCTURED, schema: dict | None = None):
    return ai_service._extract_json_reply(_call_lm_studio, messages, error, temperature, schema)


def _call_lm_studio(messages: list, temperature: float = STRUCTURED, schema: dict | None = None) -> str:
    # Looked up here so tests can stand in for the model on this module alone.
    return ai_service._call_lm_studio(messages, temperature, schema)


# Models sometimes fill an empty list with a placeholder instead of leaving it empty.
NOTHING = {"없음", "없습니다", "해당 없음", "none", "n/a", "-", "—"}


def _strings(value, limit: int, length: int = 400) -> list[str]:
    if not isinstance(value, list):
        return []
    items = [str(item).strip()[:length] for item in value]
    return [item for item in items if item and item.strip(".").lower() not in NOTHING][:limit]


def generate_outline(topic: str, material: str, minutes: int, audience: str, language: str = DEFAULT_LANGUAGE) -> dict:
    """A short talk plan: how to open, three main points, how to close."""
    language = normalize_language(language)
    write_in = "한국어" if language == DEFAULT_LANGUAGE else language_name(language)
    messages = [
        {"role": "system", "content": (
            "너는 발표 코치이다. 발표자가 발표 중에 힐끗 보고 떠올릴 수 있는 짧은 메모를 만든다. 반드시 JSON 객체 하나로만 답하라: "
            '{"opening": 도입에서 꺼낼 이야기, "points": [핵심 3개], "closing": 마무리 한마디}. '
            f"각 항목은 {write_in}로 된 25자 안팎의 짧은 키워드 메모로 쓰고(예: '정의 → 시험 문제 외우기 비유'), "
            "자료 문장을 그대로 옮기거나 대본처럼 쓰지 마라. 청중 수준과 발표 시간에 맞게 고르고, 자료에 없는 내용은 넣지 마라."
        )},
        {"role": "user", "content": (
            f"발표 주제: {topic}\n청중: {AUDIENCES[audience]}\n발표 시간: {minutes}분\n\n발표 자료:\n{material[:MATERIAL_CHARS]}"
        )},
    ]
    def attempt():
        data = _json_reply(messages, "AI가 발표 뼈대를 올바른 형식으로 보내지 않았습니다. 다시 시도해 주세요.",
                           STRUCTURED, _object(opening=STRING, points=STRINGS, closing=STRING))
        if not isinstance(data, dict):
            raise AIFormatError("AI가 발표 뼈대를 만들지 못했습니다. 다시 시도해 주세요.")
        points = _strings(data.get("points"), 5)
        opening = str(data.get("opening") or "").strip()[:400]
        closing = str(data.get("closing") or "").strip()[:400]
        if not points:
            raise AIFormatError("AI가 발표 뼈대를 만들지 못했습니다. 다시 시도해 주세요.")
        return {"opening": opening, "points": points, "closing": closing}
    return _retry_format(attempt)


def generate_questions(topic: str, material: str, transcript: str, audience: str,
                       language: str = DEFAULT_LANGUAGE, count: int = 2) -> list[str]:
    """Questions the audience would ask after the talk, aimed at what was vague or missing."""
    language = normalize_language(language)
    ask_in = "한국어 존댓말" if language == DEFAULT_LANGUAGE else language_name(language)
    messages = [
        {"role": "system", "content": (
            f"너는 발표를 들은 {AUDIENCES[audience]}이다. 발표 자료와 실제 발표 내용을 비교해, 발표에서 모호했거나 빠졌거나 "
            f"더 듣고 싶은 부분을 묻는 질문 {count}개를 만들어라. 질문은 {ask_in}로 각각 한 문장이고, 말로 답할 수 있어야 한다. "
            '반드시 JSON 배열로만 답하라: ["질문1", "질문2"]'
        )},
        {"role": "user", "content": f"발표 주제: {topic}\n\n발표 자료:\n{material[:MATERIAL_CHARS]}\n\n실제 발표(받아쓰기):\n{transcript[:MATERIAL_CHARS]}"},
    ]
    def attempt():
        data = _json_reply(messages, "AI가 질문을 올바른 형식으로 보내지 않았습니다. 다시 시도해 주세요.", CREATIVE,
                           {"type": "object", "properties": {"questions": STRINGS}, "required": ["questions"], "additionalProperties": False})
        questions = _strings(_unwrap(data, "questions"), count, 500)
        if not questions:
            raise AIFormatError("AI가 질문을 만들지 못했습니다. 다시 시도해 주세요.")
        return questions
    return _retry_format(attempt)


def evaluate_talk(topic: str, material: str, transcript: str, qa: list[dict], minutes: int, seconds: int,
                  audience: str, language: str = DEFAULT_LANGUAGE) -> dict:
    """Overall review: a 1-5 score, what went well, what was missing or wrong, structure and Q&A notes."""
    language = normalize_language(language)
    corrections = ""
    if language != DEFAULT_LANGUAGE:
        name = language_name(language)
        corrections = (f', "corrections": [어색하거나 틀린 {name} 표현 최대 3개를 "원래 표현 → 자연스러운 표현" 형식으로]')
    qa_text = "\n".join(f"질문: {t['question'][:300]}\n답: {t['answer'][:500]}" for t in qa) or "(질의응답 없음)"
    messages = [
        {"role": "system", "content": (
            "너는 발표를 평가하는 코치이다. 피드백은 한국어로, 구체적으로 써라." + _speak_rule(language) + " 반드시 JSON 객체 하나로만 답하라: "
            '{"score": 1~5 정수(자료 내용을 정확하고 빠짐없이, 청중에 맞게 설명했는지), '
            '"summary": 총평 한두 문장, "strengths": [잘한 점 최대 3개], "missing": [자료에 있는데 빠뜨린 핵심 최대 3개], '
            '"mistakes": [틀리게 말한 내용 최대 3개, 없으면 빈 배열], "structure": 도입·전개·마무리와 흐름에 대한 한두 문장, '
            f'"qa": 질의응답 답변에 대한 한 문장{corrections}}}. 받아쓰기라 맞춤법이나 띄어쓰기 실수는 평가하지 마라.'
        )},
        {"role": "user", "content": (
            f"발표 주제: {topic}\n청중: {AUDIENCES[audience]}\n목표 시간: {minutes}분, 실제 시간: {seconds // 60}분 {seconds % 60}초\n\n"
            f"발표 자료:\n{material[:MATERIAL_CHARS]}\n\n실제 발표(받아쓰기):\n{transcript[:MATERIAL_CHARS]}\n\n질의응답:\n{qa_text}"
        )},
    ]
    fields = dict(score={"type": "integer"}, summary=STRING, strengths=STRINGS, missing=STRINGS, mistakes=STRINGS, structure=STRING, qa=STRING)
    if language != DEFAULT_LANGUAGE:
        fields["corrections"] = STRINGS

    def attempt():
        data = _json_reply(messages, "AI 평가 결과의 형식이 올바르지 않습니다. 저장하지 않았습니다. 다시 시도해 주세요.", GRADING, _object(**fields))
        if not isinstance(data, dict):
            raise AIFormatError("AI 평가 결과의 형식이 올바르지 않습니다. 저장하지 않았습니다. 다시 시도해 주세요.")
        try:
            score = int(data.get("score"))
        except (TypeError, ValueError):
            score = 0
        if not 1 <= score <= 5 or not str(data.get("summary") or "").strip():
            raise AIFormatError("AI 평가 결과가 올바르지 않습니다. 저장하지 않았습니다. 다시 시도해 주세요.")
        return data, score

    data, score = _retry_format(attempt)
    summary = str(data.get("summary") or "").strip()[:1000]
    return {
        "score": score,
        "summary": summary,
        "strengths": _strings(data.get("strengths"), 3),
        "missing": _strings(data.get("missing"), 3),
        "mistakes": _strings(data.get("mistakes"), 3),
        "structure": str(data.get("structure") or "").strip()[:800],
        "qa": str(data.get("qa") or "").strip()[:800],
        "corrections": _strings(data.get("corrections"), 3) if language != DEFAULT_LANGUAGE else [],
    }
