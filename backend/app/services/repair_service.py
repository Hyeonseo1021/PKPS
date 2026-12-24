"""Real-world problem (code name: repair): a concrete situation from the subject itself (work, an
experiment, a conversation, an exam-style case) that can only be solved with what one of your notes
says. You write what to do; the grader checks it against the note. Practice in using what you
learned on a situation you have not seen. (It began as a spaceship "repair call"; the story
wrapping felt unrelated to the subject, so the situations are now plain and real.)

Calls are kept in memory only (the model answer never goes to the screen before grading); a restart
simply drops calls in progress.
"""
import re
import threading
import time
import uuid

from app.core.config import settings
from app.core.languages import DEFAULT_LANGUAGE, language_name
from app.services import achievement_service
from app.services.ai_service import AIFormatError, CREATIVE, GRADING, STRING, _json_reply, _object, _retry_format
from app.services.crew_service import load_record, pick_record

MAX_CALLS = 40
CALL_TTL = 3 * 60 * 60
VERDICTS = ("good", "partly", "no")

_calls: dict[str, dict] = {}
_lock = threading.Lock()


def _keep(call: dict) -> str:
    call_id = uuid.uuid4().hex
    now = time.time()
    with _lock:
        for key in [k for k, v in _calls.items() if now - v["at"] > CALL_TTL]:
            _calls.pop(key, None)
        while len(_calls) >= MAX_CALLS:
            _calls.pop(min(_calls, key=lambda k: _calls[k]["at"]))
        _calls[call_id] = {**call, "at": now}
    return call_id


def _take(profile_id: str, call_id: str) -> dict | None:
    """The call, removed: each call is graded once."""
    with _lock:
        call = _calls.get(call_id)
        if not call or call["profileId"] != profile_id:
            return None
        return _calls.pop(call_id)


def _clean(text, limit: int) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()[:limit]


def _gives_away(concept: str, report: str, ask: str) -> bool:
    """The report names the very idea it is testing."""
    key = re.sub(r"\s+", "", concept).lower()
    return len(key) >= 2 and key in re.sub(r"\s+", "", report + ask).lower()


def write_call(record: dict) -> dict:
    language = record["language"]
    lang_rule = "" if language == DEFAULT_LANGUAGE else (
        f" 과목이 {language_name(language)}이므로 상황 속 대사·문장·문구는 {language_name(language)}로 쓰고, 상황 설명과 질문은 한국어로 써라.")
    schema = _object(report=STRING, ask=STRING, answer=STRING, concept=STRING, why=STRING)
    messages = [
        {"role": "system", "content": "너는 학습자의 노트로 실전 응용 문제를 내는 출제자다. 노트 내용을 써야만 풀 수 있는, 그 과목에서 실제로 마주칠 상황을 낸다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"과목: {record['planet']} / 주제: {record['moon']}\n노트 제목: {record['title']}\n"
            f"노트 내용:\n{(record['text'] or record['title'])[:settings.AI_NOTE_CHARS]}\n\n"
            "이 노트의 핵심 개념 하나를 골라, 그 개념을 적용해야 풀리는 처음 보는 상황을 만들어라. "
            f"상황은 '{record['planet']}' 과목에서 실제로 마주칠 법한 구체적인 장면이어야 한다(실무, 실험, 프로젝트, 대화, 글쓰기, 시험 응용 문제 등). "
            "우주선, SF, 가상 세계 이야기로 포장하지 마라. "
            "필요한 판단은 노트 내용만으로 할 수 있어야 하고, 노트에 없는 지식이 필요하면 안 된다. "
            "상황 안에 정답이나 개념 이름을 쓰지 마라. 관측된 증상이나 숫자를 구체적으로 써라.\n"
            "report: 상황 설명 2~3문장, ask: 학습자에게 묻는 한 문장(원인이 무엇인지 또는 무엇을 해야 하는지), "
            "answer: 모범 답, 두 문장 이내로 어떤 개념을 왜 쓰는지까지, concept: 쓰이는 개념 이름(짧게), "
            f"why: 이 상황이 노트의 어떤 내용과 이어지는지 한 문장.{lang_rule}\n"
            '형식: {"report": "...", "ask": "...", "answer": "...", "concept": "...", "why": "..."}'
        )},
    ]
    error = "AI가 실전 문제를 올바른 형식으로 보내지 않았어요. 잠시 뒤 다시 시도해 주세요."
    tries = {"n": 0}

    def attempt():
        tries["n"] += 1
        data = _json_reply(messages, error, CREATIVE, schema)
        if not isinstance(data, dict):
            raise AIFormatError(error)
        call = {"report": _clean(data.get("report"), 600), "ask": _clean(data.get("ask"), 300), "answer": _clean(data.get("answer"), 600),
                "concept": _clean(data.get("concept"), 60), "why": _clean(data.get("why"), 300)}
        if not call["report"] or not call["ask"] or not call["answer"]:
            raise AIFormatError(error)
        # A report that names its own answer is no test; ask once more, then take what we get.
        if tries["n"] == 1 and _gives_away(call["concept"], call["report"], call["ask"]):
            raise AIFormatError(error)
        return call
    return _retry_format(attempt)


def start(profile_id: str, record_id: str | None, moon_id: str | None) -> dict | None:
    if not record_id and moon_id:
        record_id = pick_record(profile_id, moon_id)
    record = load_record(profile_id, record_id) if record_id else None
    if not record:
        return None
    call = write_call(record)
    call_id = _keep({"profileId": profile_id, "record": record, **call})
    return {
        "callId": call_id, "recordId": record["id"], "title": record["title"], "moonId": record["moonId"],
        "moon": record["moon"], "planetId": record["planetId"], "language": record["language"],
        "report": call["report"], "ask": call["ask"], "concept": call["concept"],
    }


def judge(call: dict, given: str) -> dict:
    """good / partly / no for the learner's answer, judged against the note and the model answer."""
    if not _clean(given, 10):
        return {"verdict": "no", "reason": "답이 비어 있어요."}
    record = call["record"]
    messages = [
        {"role": "system", "content": (
            "너는 실전 응용 문제를 채점한다. 학습자의 답을 노트 내용과 모범 답에 비춰 채점한다. "
            "핵심 판단(어떤 개념을 쓰고 왜 그런지)이 맞으면 good이다. 표현이 다르거나 더 짧아도 핵심이 맞으면 good이다. "
            "방향은 맞지만 이유가 빠졌거나 흐리면 partly, 핵심 판단이 틀렸거나 엉뚱하면 no다. 너그럽게 채점하되 틀린 내용은 틀렸다고 하라. "
            "오직 JSON으로만 답한다."
        )},
        {"role": "user", "content": (
            f"노트 내용:\n{(record['text'] or record['title'])[:settings.AI_NOTE_CHARS]}\n\n"
            f"상황: {call['report']}\n질문: {call['ask']}\n모범 답: {call['answer']}\n"
            f"학습자의 답: {given[:settings.AI_ANSWER_CHARS]}\n\n"
            "verdict: good / partly / no 중 하나, reason: 잘한 점이나 빠진 점을 한국어 한 문장으로.\n"
            '형식: {"verdict": "good", "reason": "..."}'
        )},
    ]
    schema = _object(verdict={"type": "string", "enum": list(VERDICTS)}, reason=STRING)
    error = "AI가 채점 결과를 올바른 형식으로 보내지 않았어요. 잠시 뒤 다시 시도해 주세요."

    def attempt():
        data = _json_reply(messages, error, GRADING, schema)
        verdict = str(data.get("verdict") or "").strip().lower() if isinstance(data, dict) else ""
        if verdict not in VERDICTS:
            raise AIFormatError(error)
        return {"verdict": verdict, "reason": _clean(data.get("reason"), 300)}
    return _retry_format(attempt)


def score(verdict: str, hinted: bool) -> int:
    """1~5 for the note's review schedule."""
    return {"good": 4 if hinted else 5, "partly": 3}.get(verdict, 2)


def grade(profile_id: str, call_id: str, given: str, hinted: bool) -> dict | None:
    call = _take(profile_id, call_id)
    if not call:
        return None
    try:
        result = judge(call, given)
    except Exception:
        # Put the call back so the learner can try grading again.
        with _lock:
            _calls[call_id] = call
        raise
    passed = result["verdict"] != "no"
    repairs = None
    if passed:
        try:
            repairs = (achievement_service.count(profile_id, "repairs") or {}).get("repairs")
        except Exception:
            repairs = None
    return {
        **result, "correct": passed, "passed": passed, "score": score(result["verdict"], hinted),
        "answer": call["answer"], "why": call["why"], "concept": call["concept"], "recordId": call["record"]["id"],
        "repairs": repairs,
    }
