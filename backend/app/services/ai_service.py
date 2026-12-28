import json
import re
import time
from functools import partial
from html import unescape

import requests
from app.core.config import settings
from app.core.languages import DEFAULT_LANGUAGE, language_name, normalize_language

class AIServiceError(Exception):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


class AIFormatError(AIServiceError):
    """The model answered, but not in the shape asked for. Worth one more try."""


# Grading should give the same answer the same score; writing questions can vary.
GRADING = 0.1
STRUCTURED = 0.3
CREATIVE = 0.7


def _retry_format(make, attempts: int = 2):
    """Runs make() again once when the model's reply had the wrong shape."""
    for attempt in range(attempts):
        try:
            return make()
        except AIFormatError:
            if attempt == attempts - 1:
                raise


def _schema_format(schema: dict) -> dict:
    return {"type": "json_schema", "json_schema": {"name": "answer", "strict": True, "schema": schema}}


def _array_of(item: dict, key: str) -> dict:
    """A JSON schema for {key: [item, ...]} (an object at the top, as structured output expects)."""
    return {"type": "object", "properties": {key: {"type": "array", "items": item}}, "required": [key], "additionalProperties": False}


def _object(**properties) -> dict:
    return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}


STRING = {"type": "string"}
STRINGS = {"type": "array", "items": STRING}


def _unwrap(data, key: str):
    """A list the model sent either bare or inside {key: [...]}."""
    return data.get(key) if isinstance(data, dict) else data


def provider_for(temperature: float) -> str:
    """"lmstudio" or "claude". Grading can go to its own provider (LLM_GRADING_PROVIDER)."""
    if temperature <= GRADING and settings.LLM_GRADING_PROVIDER:
        return settings.LLM_GRADING_PROVIDER
    return settings.LLM_PROVIDER


def _call_lm_studio(messages: list, temperature: float = CREATIVE, schema: dict | None = None, effort: str | None = None) -> str:
    """One chat completion from the configured provider (the name stays from when LM Studio was the only one).
    effort ("none", "low", ...) limits how long a local model thinks before it answers."""
    if provider_for(temperature) == "claude":
        return _call_claude(messages, temperature)
    return _call_local(messages, temperature, schema, effort)


CLAUDE_URL = "https://api.anthropic.com/v1/messages"


def _call_claude(messages: list, temperature: float, retry_without_temperature: bool = True) -> str:
    """One reply from the Claude API. Replies are checked the same way as local ones; the JSON shape
    is asked for in the prompt and read with _extract_json."""
    if not settings.ANTHROPIC_API_KEY:
        raise AIServiceError("Claude를 쓰도록 설정했지만 ANTHROPIC_API_KEY가 없습니다. backend/.env에 키를 넣어 주세요.", 503)
    system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
    payload = {
        "model": settings.CLAUDE_MODEL,
        "max_tokens": settings.LM_MAX_TOKENS,
        "messages": [{"role": m["role"], "content": m["content"]} for m in messages if m["role"] in ("user", "assistant")],
    }
    if system:
        payload["system"] = system
    if retry_without_temperature:
        payload["temperature"] = temperature
    headers = {"x-api-key": settings.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json"}
    try:
        response = requests.post(CLAUDE_URL, json=payload, headers=headers, timeout=90)
        if response.status_code == 400 and retry_without_temperature:
            # Some models fix their own sampling; ask again without a temperature.
            return _call_claude(messages, temperature, retry_without_temperature=False)
        if response.status_code in (401, 403):
            raise AIServiceError("Claude API 키가 올바르지 않습니다. backend/.env의 ANTHROPIC_API_KEY를 확인해 주세요.", 503)
        if response.status_code == 429:
            raise AIServiceError("Claude API 사용 한도에 걸렸습니다. 잠시 뒤 다시 시도해 주세요.", 503)
        response.raise_for_status()
    except requests.Timeout as exc:
        raise AIServiceError("Claude API의 응답이 너무 오래 걸립니다. 다시 시도해 주세요.", 504) from exc
    except requests.HTTPError as exc:
        raise AIServiceError("Claude API가 요청을 처리하지 못했습니다. 모델 이름(CLAUDE_MODEL)과 키를 확인해 주세요.") from exc
    except requests.RequestException as exc:
        raise AIServiceError("Claude API에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.", 503) from exc
    try:
        data = response.json()
        text = "".join(block.get("text", "") for block in data["content"] if block.get("type") == "text")
    except (ValueError, KeyError, TypeError) as exc:
        raise AIServiceError("Claude API의 응답을 읽을 수 없습니다. 다시 시도해 주세요.") from exc
    if data.get("stop_reason") == "max_tokens":
        raise AIFormatError("Claude 응답이 중간에서 끊겼습니다. 다시 시도해 주세요.")
    if not text.strip():
        raise AIFormatError("Claude가 빈 응답을 보냈습니다. 다시 시도해 주세요.")
    return text.strip()


LM_RETRY_WAIT = 2.0


def _status(response) -> int:
    code = getattr(response, "status_code", 200)
    return code if isinstance(code, int) else 200


def _context_full(response) -> bool:
    try:
        text = str(response.text).lower()
    except Exception:
        return False
    return "context" in text and "exceed" in text


def _log_refusal(response) -> None:
    """What the local server said when it refused, so the cause shows in the backend log."""
    try:
        text = response.text[:300].replace("\n", " ")
    except Exception:
        text = ""
    print(f"[ai] LM Studio answered {response.status_code}: {text}", flush=True)


def _call_local(messages: list, temperature: float = CREATIVE, schema: dict | None = None, effort: str | None = None) -> str:
    """One chat completion from LM Studio. With a JSON schema, LM Studio constrains the reply to it
    (structured output); a server or model that refuses response_format (or reasoning_effort) is asked again without it."""
    payload = {
        "model": settings.LM_MODEL_NAME,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": settings.LM_MAX_TOKENS
    }
    if schema:
        payload["response_format"] = _schema_format(schema)
    if effort:
        payload["reasoning_effort"] = effort
    try:
        response = requests.post(settings.LM_STUDIO_URL, json=payload, timeout=settings.LM_TIMEOUT)
        if effort and response.status_code == 400:
            return _call_local(messages, temperature, schema)
        if schema and response.status_code == 400:
            return _call_local(messages, temperature)
        # A busy server (another program using the same model filled its memory: "Context size has
        # been exceeded") often answers again a moment later: one more try before giving up.
        if _status(response) >= 500:
            _log_refusal(response)
            time.sleep(LM_RETRY_WAIT)
            response = requests.post(settings.LM_STUDIO_URL, json=payload, timeout=settings.LM_TIMEOUT)
        if _status(response) >= 400:
            _log_refusal(response)
            if _context_full(response):
                raise AIServiceError("로컬 AI 서버의 기억 공간(컨텍스트)이 가득 찼어요. 같은 모델을 쓰는 다른 프로그램이 있으면 잠시 멈추거나, "
                                     "LM Studio에서 이 모델의 컨텍스트 길이를 늘리거나 동시 요청 수를 줄인 뒤 다시 시도해 주세요.")
        response.raise_for_status()
    except requests.Timeout as exc:
        raise AIServiceError("로컬 AI 모델의 응답이 너무 오래 걸립니다. 더 가벼운 모델을 선택하거나 LM Studio 상태를 확인한 뒤 다시 시도해 주세요.", 504) from exc
    except requests.HTTPError as exc:
        raise AIServiceError("로컬 AI 서버가 요청을 처리하지 못했습니다. 모델과 서버 상태를 확인한 뒤 다시 시도해 주세요.") from exc
    except requests.RequestException as exc:
        raise AIServiceError("로컬 AI 서버에 연결할 수 없습니다. LM Studio 서버를 확인한 뒤 다시 시도해 주세요.", 503) from exc

    try:
        data = response.json()
        choice = data["choices"][0]
        content = choice["message"]["content"]
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise AIServiceError("로컬 AI 서버의 응답을 읽을 수 없습니다. 다시 시도해 주세요.") from exc
    if choice.get("finish_reason") == "length":
        raise AIFormatError("로컬 AI 응답이 중간에서 끊겼습니다. 다시 시도해 주세요.")
    if not isinstance(content, str) or not content.strip():
        raise AIFormatError("로컬 AI 서버가 빈 응답을 보냈습니다. 다시 시도해 주세요.")
    return content.strip()

def _persona_line(persona: str | None) -> str:
    return f" 너의 성격: {persona} 말투와 묻는 방식에만 이 성격이 드러나게 하라." if persona else ""


def generate_feynman_question(topic_name: str, content: str, language: str = DEFAULT_LANGUAGE, relation: str | None = None,
                              persona: str | None = None, memory: dict | None = None) -> str:
    """
    Generates a Feynman technique question based on the user's actual record content,
    asked in the planet's study language.
    """
    language = normalize_language(language)
    content = _plain_text(content)[:settings.AI_NOTE_CHARS]
    if language == DEFAULT_LANGUAGE:
        system = "너는 지구인의 지식을 테스트하는 외계인 학자이다. 반드시 한국어 존댓말로 질문 한 문장만 작성하라. 자기소개, 서론, 해설, 인사말은 쓰지 말고 물음표(?)로 끝내라."
        instruction = "이 내용 중에서 가장 핵심이 되는 한 가지 개념을 골라, 그걸 전혀 모르는 사람에게 어떻게 설명할지 묻는 한국어 질문을 한 문장으로 작성해 주세요. 반드시 완결된 문장으로 끝내고 마지막에 물음표(?)를 붙여 주세요."
    else:
        name = language_name(language)
        system = f"너는 지구인의 지식을 테스트하는 외계인 학자이다. 지구인은 지금 {name}로 말하기를 연습하고 있다. 반드시 {name}로만 질문 한 문장을 작성하라. 한국어나 번역, 자기소개, 해설은 쓰지 말고 물음표로 끝내라."
        instruction = f"이 내용 중에서 가장 핵심이 되는 한 가지 개념을 골라, 그걸 전혀 모르는 사람에게 어떻게 설명할지 묻는 질문을 {name}로 한 문장만 작성해 주세요. 말로 대답하기 좋은 자연스러운 구어체로, 마지막에 물음표를 붙여 주세요."
    system += _persona_line(persona)
    if memory:
        # The alien remembers the last call on this note that went badly, and goes back to the gap.
        instruction += (f" 지난번 통화에서 지구인은 이 질문에 잘 답하지 못했다: \"{memory['question'][:300]}\" "
                        f"(그때 평가: {memory['feedback'][:300]}). 이번에는 그때 부족했던 부분을 다른 각도에서 다시 확인하는 질문을 하라. "
                        "같은 질문을 되풀이하지 말고, '지난번에' 같은 말도 붙이지 마라.")
    elif relation:
        # From the concept map: ask about how two ideas connect, the best test of understanding.
        instruction += f" 단, 이번에는 개념 지도에 있는 이 관계를 설명하게 하는 질문으로 하라: {relation}. 관계를 그대로 말해 주지 말고, 왜 그런지나 어떻게 다른지를 묻는다."
    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": f"다음은 지구인이 작성한 지식입니다:\n\n[주제: {topic_name}]\n{content}\n\n{instruction}"}
    ]
    def attempt():
        question = _call_lm_studio(messages, CREATIVE).strip()
        if not question.endswith(("?", "？")):
            raise AIFormatError("AI 질문이 문장 중간에서 끊겼습니다. 다시 시도해 주세요.")
        return question
    return _retry_format(attempt)

def _conversation(question: str, answer: str, follow_ups: list[dict] | None) -> str:
    # Long answers are cut so the note, the call and the reply all fit in the model's context.
    lines = [f"외계인: {question[:600]}", f"지구인: {answer[:settings.AI_ANSWER_CHARS]}"]
    for turn in follow_ups or []:
        lines += [f"외계인(꼬리 질문): {turn['question'][:400]}", f"지구인: {turn['answer'][:settings.AI_ANSWER_CHARS // 3]}"]
    return "\n".join(lines)


FOLLOW_UP_SCHEMA = _object(covered=STRINGS, missing=STRINGS, question=STRING)


def _bigrams(text: str) -> set[str]:
    letters = re.sub(r"[\W_]+", "", text.lower())
    return {letters[i:i + 2] for i in range(len(letters) - 1)}


def _repeats(question: str, earlier: list[str], threshold: float = 0.6) -> bool:
    """True when the question is close to one already asked (shared letter pairs, Jaccard)."""
    mine = _bigrams(question)
    for other in earlier:
        theirs = _bigrams(other)
        if mine and theirs and len(mine & theirs) / len(mine | theirs) >= threshold:
            return True
    return False


def generate_follow_up(topic_name: str, content: str, question: str, answer: str,
                       follow_ups: list[dict] | None = None, language: str = DEFAULT_LANGUAGE, persona: str | None = None) -> str | None:
    """Asks about the weakest point of the learner's explanation, or returns None when it is complete.

    The model first lists what the learner already said and what is still missing, then asks
    only about a missing point; a small model re-asks covered points far less this way. A
    question close to one already asked, or a reply in the wrong shape, ends the follow-ups.
    """
    language = normalize_language(language)
    name = language_name(language)
    content = _plain_text(content)[:settings.AI_NOTE_CHARS]
    style = "한국어 존댓말로" if language == DEFAULT_LANGUAGE else f"{name}로만, 말로 답하기 좋은 구어체로"
    messages = [
        {"role": "system", "content": (
            "너는 지구인의 설명을 듣고 있는 호기심 많은 외계인 학자이다. 정답 기준 지식과 대화를 비교해 JSON으로 답하라.\n"
            "covered: 지구인이 대화 전체(꼬리 질문에 한 답 포함)에서 이미 말한 핵심을 짧게 나열.\n"
            "missing: 정답 기준 지식의 핵심 중 covered에 없거나, 지구인이 틀리게 말한 것을 짧게 나열. 이미 말한 것은 절대 넣지 마라.\n"
            f"question: missing 중 가장 중요한 하나만 {style} 한 문장으로 묻고 물음표로 끝내라. "
            "이미 물어본 질문과 같은 것을 묻지 마라. missing이 비었으면 question은 빈 문자열로 둬라."
            + _persona_line(persona)
        )},
        {"role": "user", "content": f"정답 기준 지식:\n[주제: {topic_name}]\n{content}\n\n지금까지의 대화:\n{_conversation(question, answer, follow_ups)}"},
    ]
    try:
        data = _retry_format(lambda: _json_reply(messages, "AI 꼬리 질문 형식이 올바르지 않습니다.", STRUCTURED, FOLLOW_UP_SCHEMA))
    except AIFormatError:
        return None
    if not isinstance(data, dict):
        return None
    missing = [m for m in data.get("missing") or [] if isinstance(m, str) and m.strip()]
    reply = str(data.get("question") or "").strip()
    if not missing or not reply.endswith(("?", "？")):
        return None
    # Keep only the last sentence if the model added a preamble.
    reply = re.split(r"(?<=[.!。])\s+", reply)[-1].strip()[:500]
    if _repeats(reply, [question] + [turn["question"] for turn in follow_ups or []]):
        return None
    return reply


def evaluate_feynman_answer(topic_name: str, content: str, question: str, answer: str, language: str = DEFAULT_LANGUAGE,
                            follow_ups: list[dict] | None = None, persona: str | None = None) -> dict:
    """
    Evaluates the user's answer based on the original content. For non-Korean planets
    the feedback also corrects grammar and expression in the study language.
    """
    language = normalize_language(language)
    content = _plain_text(content)[:settings.AI_NOTE_CHARS]
    instruction = "이 답변이 정답 기준 지식을 논리적이고 정확하게 잘 설명했는지 1~5점 척도로 평가하고, 그 이유를 피드백해라."
    if follow_ups:
        instruction = ("꼬리 질문에 대한 답까지 대화 전체를 보고, 지구인이 정답 기준 지식을 논리적이고 정확하게 설명했는지 "
                       "1~5점 척도로 평가하고, 잘한 점과 부족한 점을 피드백해라.")
    if language != DEFAULT_LANGUAGE:
        name = language_name(language)
        instruction += (
            f" 지구인은 {name} 말하기를 연습 중이며 답변은 음성 인식으로 받아쓴 것일 수 있다."
            " 점수는 내용만으로 매겨라. 피드백은 한국어로 쓰되, 내용 평가 뒤에 '표현 교정:' 줄을 두고"
            f" 어색하거나 틀린 {name} 표현을 최대 3개까지 '원래 표현 → 자연스러운 표현' 형식으로 고쳐 주고,"
            " 고칠 것이 없으면 잘한 표현을 하나 칭찬하라. 피드백 안에는 대괄호를 쓰지 마라."
        )
    if persona:
        instruction += f" 피드백 말투에는 너의 성격({persona})이 살짝 드러나게 하되, 점수와 내용 평가는 성격과 상관없이 똑같이 정확하게 하라."
    messages = [
        {"role": "system", "content": "너는 지식을 평가하는 외계인이다. 결과를 오직 다음 포맷으로만 반환하라. 다른 말은 절대 덧붙이지 마라.\n[SCORE: (1부터 5까지 숫자)]\n[FEEDBACK: (피드백 내용)]"},
        {"role": "user", "content": (
            f"정답 기준 지식:\n{content}\n\n대화:\n{_conversation(question, answer, follow_ups)}\n\n{instruction}"
            if follow_ups else
            f"정답 기준 지식:\n{content}\n\n외계인(너)의 질문:\n{question}\n\n지구인의 답변:\n{answer}\n\n{instruction}"
        )}
    ]

    def attempt():
        raw_response = _call_lm_studio(messages, GRADING)
        score_match = re.search(r'\[SCORE:\s*(\d+)\]', raw_response, re.IGNORECASE)
        # Up to the last "]", so brackets inside the feedback do not cut it short.
        feedback_match = re.search(r'\[FEEDBACK:\s*(.*)\]', raw_response, re.IGNORECASE | re.DOTALL)
        if not score_match or not feedback_match or not feedback_match.group(1).strip():
            raise AIFormatError("AI 평가 결과의 형식이 올바르지 않습니다. 답변을 저장하지 않았습니다. 다시 시도해 주세요.")
        score = int(score_match.group(1))
        if not 1 <= score <= 5:
            raise AIFormatError("AI 평가 점수가 범위를 벗어났습니다. 답변을 저장하지 않았습니다. 다시 시도해 주세요.")
        return {"score": score, "feedback": feedback_match.group(1).strip()}
    return _retry_format(attempt)

def evaluate_blank_sheet(topic_name: str, content: str, user_answer: str) -> dict:
    """
    Evaluates a blank sheet recall attempt and returns JSON with remembered and missed concepts.
    """
    content = _plain_text(content)[:settings.AI_NOTE_CHARS]
    messages = [
        {"role": "system", "content": "너는 지구인의 백지 복습 훈련을 채점하는 스캐너이다. 사용자의 응답과 원본 지식을 비교하여, 사용자가 잘 기억해낸 개념(remembered)과 아예 빼먹거나 틀린 핵심 개념(missed)을 각각 간결한 문장으로 찾아내라. 반드시 오직 JSON 포맷으로만 응답해야 하며 마크다운 코드 블록이나 다른 말은 절대 덧붙이지 마라.\n\n{\"remembered\": [\"개념1 요약\", \"개념2 요약\"], \"missed\": [\"누락된 개념3\", \"누락된 개념4\"]}"},
        {"role": "user", "content": f"정답 기준 지식:\n[주제: {topic_name}]\n{content}\n\n지구인의 백지 복습 내용:\n{user_answer[:settings.AI_ANSWER_CHARS + 1000]}"}
    ]

    error = "AI가 백지 복습 결과를 올바른 형식으로 보내지 않았습니다. 다시 시도해 주세요."

    def attempt():
        data = _json_reply(messages, error, GRADING, _object(remembered=STRINGS, missed=STRINGS))
        if not isinstance(data, dict) or any(
            not isinstance(data.get(key), list) or any(not isinstance(item, str) for item in data[key])
            for key in ("remembered", "missed")
        ):
            raise AIFormatError(error)
        return {"remembered": data["remembered"], "missed": data["missed"]}
    return _retry_format(attempt)

def generate_moon_summary(moon_name: str, records: list) -> str:
    """
    Generates a 3-line core summary synthesizing all knowledge records in a moon.
    """
    if not records:
        return "아직 기록된 지식이 없습니다. 새로운 지식을 주입하여 코어를 활성화하세요."

    combined_knowledge = "\n".join(
        f"- {r.get('title', '')}: {_plain_text(r.get('content') or r.get('summary') or '')[:400]}"
        for r in records[:15] if r.get('sourceType') != 'Memo'
    )

    messages = [
        {"role": "system", "content": "너는 지구인의 지식 저장소를 관리하는 AI 코어이다. 사용자가 입력한 여러 파편화된 지식들을 종합하여, 전체를 관통하는 핵심 요약본을 딱 3개의 간결하고 통찰력 있는 문장으로 작성하라. 반드시 한국어로 작성하고, 마크다운 코드 블록이나 불필요한 말은 제외하라."},
        {"role": "user", "content": f"위성(주제): {moon_name}\n\n현재까지 누적된 지식 조각들:\n{combined_knowledge}\n\n이 지식들을 융합하여 핵심 요약 3줄을 만들어라."}
    ]
    return _call_lm_studio(messages)

_TRANSLATIONS: dict[str, str] = {}
_TRANSLATIONS_KEPT = 300


def translate_to_korean(text: str) -> str:
    """A natural Korean rendering of a question (and its choices) asked in a study language.

    Kept in memory, so opening the same question's meaning again costs nothing.
    """
    text = text.strip()
    if text in _TRANSLATIONS:
        return _TRANSLATIONS[text]
    messages = [
        {"role": "system", "content": (
            "너는 외국어 학습자를 돕는 번역가이다. 주어진 글을 자연스러운 한국어로 옮겨라. "
            "줄 나눔은 그대로 지키고, 설명이나 따옴표 없이 번역문만 답하라. 전문 용어는 한국어 뒤 괄호에 원문을 적어도 된다."
        )},
        {"role": "user", "content": text},
    ]
    korean = _call_lm_studio(messages, GRADING).strip().strip('"')
    if not korean:
        raise AIFormatError("번역을 받지 못했습니다. 다시 시도해 주세요.")
    if len(_TRANSLATIONS) >= _TRANSLATIONS_KEPT:
        _TRANSLATIONS.pop(next(iter(_TRANSLATIONS)))
    _TRANSLATIONS[text] = korean
    return korean


CARD_LIMITS = {"title": 240, "summary": 5000, "content": 50000}


def cards_from_section(text: str, source_label: str, part: int = 1, parts: int = 1) -> list[dict]:
    """Study cards (title, summary, content) from one section of imported material: 1 to 3 cards."""
    where = f"의 {part}/{parts} 부분" if parts > 1 else ""
    messages = [
        {"role": "system", "content": (
            "너는 학습 노트를 정리하는 조교이다. 주어진 글을 공부하기 좋은 핵심 노트 카드 1~3개로 나눠 JSON으로 답하라. "
            "내용이 적으면 카드를 적게 만들어라. 각 카드는 title(짧은 제목), summary(한두 문장 요약), "
            "content(핵심 설명, 600자 이내, 문단은 빈 줄로 구분)를 가진다. 원문에 없는 내용은 지어내지 말고, "
            "목차·참고문헌·광고·메뉴 같은 부분은 무시하라. 원문이 한국어가 아니어도 설명은 한국어로 쓰되 용어는 원문 표기를 함께 적어라."
        )},
        {"role": "user", "content": f"{source_label}{where}:\n{text}"},
    ]
    schema = _array_of(_object(title=STRING, summary=STRING, content=STRING), "cards")

    def attempt():
        cards = _unwrap(_json_reply(messages, "AI가 카드를 올바른 형식으로 만들지 못했습니다.", STRUCTURED, schema), "cards")
        if not isinstance(cards, list) or not cards:
            raise AIFormatError("AI가 카드 목록을 만들지 못했습니다.")
        cards = cards[:3]
        for card in cards:
            if not isinstance(card, dict) or any(
                not isinstance(card.get(key), str) or not card[key].strip() or len(card[key]) > limit
                for key, limit in CARD_LIMITS.items()
            ):
                raise AIFormatError("AI가 카드 내용을 올바르게 만들지 못했습니다.")
        return [{key: card[key].strip() for key in CARD_LIMITS} for card in cards]
    return _retry_format(attempt)


def _extract_json(raw: str):
    """Parse JSON from a model reply, tolerating code fences or a sentence around it."""
    text = raw.strip()
    fenced = re.search(r"```(?:json)?\s*(.*?)```", text, re.DOTALL)
    if fenced:
        text = fenced.group(1).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        starts = [i for i in (text.find("["), text.find("{")) if i != -1]
        if not starts:
            raise
        start = min(starts)
        end = max(text.rfind("]"), text.rfind("}"))
        return json.loads(text[start:end + 1])


def _extract_json_reply(call, messages: list, error: str, temperature: float, schema: dict | None):
    try:
        return _extract_json(call(messages, temperature, schema))
    except (json.JSONDecodeError, ValueError) as exc:
        raise AIFormatError(error) from exc


def _json_reply(messages: list, error: str, temperature: float = STRUCTURED, schema: dict | None = None, effort: str | None = None):
    """The model's reply as parsed JSON; a reply that is not JSON is a format error (retried once)."""
    call = partial(_call_lm_studio, effort=effort) if effort else _call_lm_studio
    return _extract_json_reply(call, messages, error, temperature, schema)


def _plain_text(html: str) -> str:
    """Note HTML as plain text for prompts: no tags, no inline image data, entities decoded,
    tables kept readable ("머리 | 머리 / 값 | 값")."""
    text = re.sub(r"<(img|svg)\b[^>]*>", " ", html or "", flags=re.IGNORECASE)
    text = re.sub(r"data:[a-z]+/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+", " ", text)
    # Tables: cells apart with "|", rows apart with "/", so the model can still read them as a table.
    text = re.sub(r"</t[hd]>\s*(?=<t[hd]\b)", " | ", text, flags=re.IGNORECASE)
    text = re.sub(r"</tr>", " / ", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", unescape(text)).strip()


def extract_terms(title: str, content: str, language: str = DEFAULT_LANGUAGE, existing: list[str] | None = None) -> list[dict]:
    """Suggests glossary terms (term, definition, example) found in a record. Nothing is saved here."""
    language = normalize_language(language)
    name = language_name(language)
    skip = ", ".join(existing or [])[:2000]
    vocab_rule = (
        f" 이 과목은 {name} 학습용이므로 용어는 {name} 단어나 표현으로 뽑고, 뜻은 한국어로, 예문은 {name}로 써라."
        if language != DEFAULT_LANGUAGE else " 뜻과 예시는 한국어로 써라."
    )
    messages = [
        {"role": "system", "content": "너는 학습 노트에서 용어장을 만드는 도우미이다. 반드시 JSON 배열로만 답하라. 각 항목은 {\"term\": 용어, \"definition\": 한두 문장 뜻, \"example\": 짧은 예시나 예문} 형식이다. 마크다운이나 설명은 쓰지 마라." + vocab_rule},
        {"role": "user", "content": f"노트 제목: {title}\n노트 내용:\n{_plain_text(content)[:settings.AI_NOTE_CHARS]}\n\n이미 용어장에 있는 용어(제외): {skip or '없음'}\n\n이 노트에서 복습할 가치가 있는 핵심 용어를 최대 8개 뽑아라. 노트에 실제로 나오는 용어만 고르라."},
    ]
    error = "AI가 용어 목록을 올바른 형식으로 보내지 않았습니다. 다시 시도해 주세요."
    schema = _array_of(_object(term=STRING, definition=STRING, example=STRING), "terms")

    def attempt():
        data = _unwrap(_json_reply(messages, error, STRUCTURED, schema), "terms")
        if not isinstance(data, list):
            raise AIFormatError(error)
        return data
    data = _retry_format(attempt)
    terms = []
    seen = {t.strip().lower() for t in existing or []}
    for item in data:
        if not isinstance(item, dict):
            continue
        term = str(item.get("term", "")).strip()[:200]
        definition = str(item.get("definition", "")).strip()[:5000]
        if not term or not definition or term.lower() in seen:
            continue
        seen.add(term.lower())
        terms.append({"term": term, "definition": definition, "example": str(item.get("example", "") or "").strip()[:2000]})
    if not terms:
        raise AIServiceError("이 기록에서 새로 뽑을 용어를 찾지 못했습니다.", 422)
    return terms[:8]


def generate_quiz_questions(title: str, content: str, language: str = DEFAULT_LANGUAGE, avoid: list[str] | None = None) -> list[dict]:
    """Makes up to 4 review questions for one record: multiple choice and short answer.
    `avoid` lists questions already asked, so a fresh set asks about other things or in other ways."""
    language = normalize_language(language)
    lang_rule = "" if language == DEFAULT_LANGUAGE else (
        f" 문제와 보기와 정답은 {language_name(language)}로, 해설은 한국어로 써라."
        " 학습자가 그 언어를 연습 중이므로 문제는 짧은 한 문장(20단어 안쪽)으로, 보기와 정답도 짧고 쉬운 표현으로 써라.")
    messages = [
        {"role": "system", "content": "너는 복습 퀴즈 출제자이다. 반드시 JSON 배열로만 답하라. 각 문제는 다음 둘 중 하나다.\n"
            "객관식: {\"type\": \"choice\", \"question\": 질문, \"choices\": [보기 4개], \"answer\": 정답 보기와 똑같은 문자열, \"explanation\": 한 문장 해설}\n"
            "단답형: {\"type\": \"short\", \"question\": 질문, \"choices\": [], \"answer\": 짧은 모범 답, \"explanation\": 한 문장 해설}\n"
            "마크다운이나 다른 말은 쓰지 마라. 기본은 한국어다." + lang_rule},
        {"role": "user", "content": f"노트 제목: {title}\n노트 내용:\n{_plain_text(content)[:settings.AI_NOTE_CHARS]}\n\n이 노트 내용만으로 풀 수 있는 문제를 객관식 3개, 단답형 1개 만들어라. 단순 암기보다 이해를 확인하는 문제를 우선하라."
            + ("\n\n이미 낸 문제(같은 것을 묻지 말고 다른 부분이나 다른 각도로 물어라):\n" + "\n".join(f"- {q}" for q in avoid[:20]) if avoid else "")},
    ]
    item_schema = _object(type={"type": "string", "enum": ["choice", "short"]}, question=STRING, choices=STRINGS, answer=STRING, explanation=STRING)
    return _retry_format(lambda: _quiz_from(_unwrap(_json_reply(
        messages, "AI가 퀴즈를 올바른 형식으로 보내지 않았습니다. 다시 시도해 주세요.", STRUCTURED, _array_of(item_schema, "questions")), "questions")))


def _quiz_from(data) -> list[dict]:
    questions = []
    for item in data if isinstance(data, list) else []:
        if not isinstance(item, dict):
            continue
        kind = item.get("type")
        question = str(item.get("question", "")).strip()[:1000]
        answer = str(item.get("answer", "")).strip()[:500]
        explanation = str(item.get("explanation", "") or "").strip()[:1000]
        if not question or not answer:
            continue
        if kind == "choice":
            choices = [str(c).strip()[:300] for c in item.get("choices") or [] if str(c).strip()]
            if len(choices) < 2 or answer not in choices:
                continue
            questions.append({"type": "choice", "question": question, "choices": choices[:5], "answer": answer, "explanation": explanation})
        elif kind == "short":
            questions.append({"type": "short", "question": question, "choices": [], "answer": answer, "explanation": explanation})
    if not questions:
        raise AIFormatError("AI가 쓸 수 있는 퀴즈를 만들지 못했습니다. 다시 시도해 주세요.")
    return questions[:4]


def grade_short_answer(question: str, expected: str, given: str, language: str = DEFAULT_LANGUAGE) -> dict:
    """Whether a short answer means the same as the model answer. Wording, spelling and particles don't matter."""
    language = normalize_language(language)
    messages = [
        {"role": "system", "content": (
            "너는 단답형 복습 문제를 채점한다. 학습자의 답이 모범 답과 같은 뜻이면 맞음이다. 표현, 맞춤법, 조사, 어순, 대소문자는 따지지 말고, "
            "핵심 개념이 빠졌거나 틀렸으면 틀림이다. 반드시 JSON 객체 하나로만 답하라: "
            '{"correct": true 또는 false, "reason": 한국어 한 문장 이유}'
        )},
        {"role": "user", "content": f"문제: {question}\n모범 답: {expected}\n학습자의 답: {given}"},
    ]
    schema = _object(correct={"type": "boolean"}, reason=STRING)
    error = "AI가 채점 결과를 올바른 형식으로 보내지 않았습니다. 직접 맞았는지 골라 주세요."

    def attempt():
        data = _json_reply(messages, error, GRADING, schema)
        if not isinstance(data, dict) or not isinstance(data.get("correct"), bool):
            raise AIFormatError(error)
        return {"correct": data["correct"], "reason": str(data.get("reason") or "").strip()[:300]}
    return _retry_format(attempt)
