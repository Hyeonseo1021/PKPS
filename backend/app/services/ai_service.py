import requests
import re
import json
from app.core.config import settings

class AIServiceError(Exception):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code

def _call_lm_studio(messages: list) -> str:
    payload = {
        "model": settings.LM_MODEL_NAME,
        "messages": messages,
        "temperature": 0.7,
        "max_tokens": settings.LM_MAX_TOKENS
    }
    try:
        response = requests.post(settings.LM_STUDIO_URL, json=payload, timeout=60)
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
        raise AIServiceError("로컬 AI 응답이 중간에서 끊겼습니다. 다시 시도해 주세요.")
    if not isinstance(content, str) or not content.strip():
        raise AIServiceError("로컬 AI 서버가 빈 응답을 보냈습니다. 다시 시도해 주세요.")
    return content.strip()

def generate_feynman_question(topic_name: str, content: str) -> str:
    """
    Generates a Feynman technique question based on the user's actual record content.
    """
    messages = [
        {"role": "system", "content": "너는 지구인의 지식을 테스트하는 외계인 학자이다. 반드시 한국어 존댓말로 질문 한 문장만 작성하라. 자기소개, 서론, 해설, 인사말은 쓰지 말고 물음표(?)로 끝내라."},
        {"role": "user", "content": f"다음은 지구인이 작성한 지식입니다:\n\n[주제: {topic_name}]\n{content}\n\n이 내용 중에서 가장 핵심이 되는 한 가지 개념을 골라, 그걸 전혀 모르는 사람에게 어떻게 설명할지 묻는 한국어 질문을 한 문장으로 작성해 주세요. 반드시 완결된 문장으로 끝내고 마지막에 물음표(?)를 붙여 주세요."}
    ]
    question = _call_lm_studio(messages).strip()
    if not question.endswith(("?", "？")):
        raise AIServiceError("AI 질문이 문장 중간에서 끊겼습니다. 다시 시도해 주세요.")
    return question

def evaluate_feynman_answer(topic_name: str, content: str, question: str, answer: str) -> dict:
    """
    Evaluates the user's answer based on the original content.
    """
    messages = [
        {"role": "system", "content": "너는 지식을 평가하는 외계인이다. 결과를 오직 다음 포맷으로만 반환하라. 다른 말은 절대 덧붙이지 마라.\n[SCORE: (1부터 5까지 숫자)]\n[FEEDBACK: (피드백 내용)]"},
        {"role": "user", "content": f"정답 기준 지식:\n{content}\n\n외계인(너)의 질문:\n{question}\n\n지구인의 답변:\n{answer}\n\n이 답변이 정답 기준 지식을 논리적이고 정확하게 잘 설명했는지 1~5점 척도로 평가하고, 그 이유를 피드백해라."}
    ]

    raw_response = _call_lm_studio(messages)

    score_match = re.search(r'\[SCORE:\s*(\d+)\]', raw_response, re.IGNORECASE)
    feedback_match = re.search(r'\[FEEDBACK:\s*(.*?)\]', raw_response, re.IGNORECASE | re.DOTALL)
    if not score_match or not feedback_match or not feedback_match.group(1).strip():
        raise AIServiceError("AI 평가 결과의 형식이 올바르지 않습니다. 답변을 저장하지 않았습니다. 다시 시도해 주세요.")
    score = int(score_match.group(1))
    if not 1 <= score <= 5:
        raise AIServiceError("AI 평가 점수가 범위를 벗어났습니다. 답변을 저장하지 않았습니다. 다시 시도해 주세요.")
    return {
        "score": score,
        "feedback": feedback_match.group(1).strip()
    }

def evaluate_blank_sheet(topic_name: str, content: str, user_answer: str) -> dict:
    """
    Evaluates a blank sheet recall attempt and returns JSON with remembered and missed concepts.
    """
    messages = [
        {"role": "system", "content": "너는 지구인의 백지 복습 훈련을 채점하는 스캐너이다. 사용자의 응답과 원본 지식을 비교하여, 사용자가 잘 기억해낸 개념(remembered)과 아예 빼먹거나 틀린 핵심 개념(missed)을 각각 간결한 문장으로 찾아내라. 반드시 오직 JSON 포맷으로만 응답해야 하며 마크다운 코드 블록이나 다른 말은 절대 덧붙이지 마라.\n\n{\"remembered\": [\"개념1 요약\", \"개념2 요약\"], \"missed\": [\"누락된 개념3\", \"누락된 개념4\"]}"},
        {"role": "user", "content": f"정답 기준 지식:\n[주제: {topic_name}]\n{content}\n\n지구인의 백지 복습 내용:\n{user_answer}"}
    ]

    raw_response = _call_lm_studio(messages)

    try:
        data = json.loads(raw_response)
    except json.JSONDecodeError as exc:
        raise AIServiceError("AI가 백지 복습 결과를 올바른 형식으로 보내지 않았습니다. 다시 시도해 주세요.") from exc
    if not isinstance(data, dict) or any(
        not isinstance(data.get(key), list) or any(not isinstance(item, str) for item in data[key])
        for key in ("remembered", "missed")
    ):
        raise AIServiceError("AI가 백지 복습 결과를 올바른 형식으로 보내지 않았습니다. 다시 시도해 주세요.")
    return {"remembered": data["remembered"], "missed": data["missed"]}

def generate_moon_summary(moon_name: str, records: list) -> str:
    """
    Generates a 3-line core summary synthesizing all knowledge records in a moon.
    """
    if not records:
        return "아직 기록된 지식이 없습니다. 새로운 지식을 주입하여 코어를 활성화하세요."

    combined_knowledge = "\n".join([f"- {r.get('title', '')}: {r.get('content', r.get('summary', ''))}" for r in records[:15]])

    messages = [
        {"role": "system", "content": "너는 지구인의 지식 저장소를 관리하는 AI 코어이다. 사용자가 입력한 여러 파편화된 지식들을 종합하여, 전체를 관통하는 핵심 요약본을 딱 3개의 간결하고 통찰력 있는 문장으로 작성하라. 반드시 한국어로 작성하고, 마크다운 코드 블록이나 불필요한 말은 제외하라."},
        {"role": "user", "content": f"위성(주제): {moon_name}\n\n현재까지 누적된 지식 조각들:\n{combined_knowledge}\n\n이 지식들을 융합하여 핵심 요약 3줄을 만들어라."}
    ]
    return _call_lm_studio(messages)

def ingest_paper_text(text: str) -> list:
    """
    Analyzes the provided paper text and generates a list of 3 knowledge records (archives)
    that summarize the key points or questions.
    """
    messages = [
        {"role": "system", "content": "너는 대학원생을 위한 논문 분석 AI이다. 다음 논문 내용(또는 초록)을 분석하고, 사용자가 공부하기 쉽게 3개의 핵심 노트 카드(Knowledge Record)로 쪼개어 반환하라. 반드시 유효한 JSON 배열(Array) 형식으로만 응답하라. 각 객체는 'title', 'summary', 'content' 키를 가져야 한다. (예: [{\"title\": \"...\", \"summary\": \"...\", \"content\": \"...\"}])"},
        {"role": "user", "content": f"논문 텍스트:\n{text}"}
    ]

    raw_response = _call_lm_studio(messages)

    try:
        records = json.loads(raw_response)
    except json.JSONDecodeError as exc:
        raise AIServiceError("AI가 논문 분석 결과를 올바른 형식으로 보내지 않았습니다. 카드가 저장되지 않았습니다. 다시 시도해 주세요.") from exc
    if not isinstance(records, list) or not records or len(records) > 3:
        raise AIServiceError("AI가 논문 카드 목록을 올바르게 만들지 못했습니다. 카드가 저장되지 않았습니다. 다시 시도해 주세요.")
    limits = {"title": 240, "summary": 5000, "content": 50000}
    for record in records:
        if not isinstance(record, dict) or any(
            not isinstance(record.get(key), str) or not record[key].strip() or len(record[key]) > limit
            for key, limit in limits.items()
        ):
            raise AIServiceError("AI가 논문 카드 내용을 올바르게 만들지 못했습니다. 카드가 저장되지 않았습니다. 다시 시도해 주세요.")
    return records
