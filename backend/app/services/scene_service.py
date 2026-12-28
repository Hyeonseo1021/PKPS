"""People of a scene in the simulation lab who are talked to in the language being learned.

The model only understands and answers: it picks one of the things the person can do from a list the
scene sends along. What then happens (prices, money, who walks where) is worked out by the app
(frontend/src/utils/simTown.ts), so nothing the model makes up can change the scene.

Answering and correcting are two requests: a local model asked for both mixes them up, and this way
the answer doesn't wait for the correction.
"""
import re

from app.services.ai_service import AIFormatError, CREATIVE, GRADING, STRING, _json_reply, _object, _retry_format

ERROR = "상대가 알아듣지 못했어요. 다시 한번 말해 주세요."
NOTHING = "none"
MAX_COUNT, MAX_ITEMS = 9, 5
# How long a local model may think first. Picking the act needs it (without, it sells at a mere question); correcting doesn't.
ANSWER_EFFORT, CORRECT_EFFORT = None, "none"


def _clean(text, limit: int) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()[:limit]


def _words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower().replace("'", "").replace("’", ""))


def _lines(items) -> str:
    return "\n".join(f"- {item}" for item in items) or "- nothing"


def _items(raw, thing_ids: list[str]) -> list[dict]:
    """The listed things with sane counts, each once."""
    found: dict[str, int] = {}
    for item in raw if isinstance(raw, list) else []:
        thing, count = (item.get("thing"), item.get("count")) if isinstance(item, dict) else (None, None)
        if thing in thing_ids:
            count = count if isinstance(count, int) and not isinstance(count, bool) else 1
            found[thing] = min(MAX_COUNT, found.get(thing, 0) + max(1, count))
    return [{"thing": thing, "count": count} for thing, count in found.items()][:MAX_ITEMS]


def answer(name: str, role: str, facts: list[str], acts: list[dict], things: list[dict], history: list[dict], said: str) -> dict:
    """{reply, act, items: [{thing, count}]}. act is "none" when the person only talks."""
    act_ids, thing_ids = [a["id"] for a in acts], [t["id"] for t in things]
    # The act comes first, so that the words are written to fit it.
    schema = _object(
        act={"type": "string", "enum": [NOTHING, *act_ids]},
        items={"type": "array", "items": _object(thing={"type": "string", "enum": thing_ids or [NOTHING]}, count={"type": "integer"})},
        reply=STRING,
    )
    can = _lines(f"{a['id']}: {a['when']}" for a in acts)
    have = _lines(f"{t['id']}: {t['name']}" for t in things)
    system = (
        f"You play {name} in a small town. {role}\n"
        f"True right now:\n{_lines(facts)}\n"
        f"act, one of:\n{can}\n- {NOTHING}: anything else, such as a question, a greeting or an unclear wish\n"
        f"items, every thing the act is about with its count:\n{have}\n"
        "reply: what you say, in simple spoken English, one or two short friendly sentences that fit the act.\n"
        "Go by exactly what the visitor said, even if it seems a mistake. Never invent goods, prices, times or places. "
        "If the visitor does not speak English, say that you only understand English.\n"
        "Answer with JSON only."
    )
    talk = "\n".join((name if turn["who"] == "them" else "Visitor") + ": " + _clean(turn["text"], 400) for turn in history)
    so_far = f"So far:\n{talk}\n\n" if talk else ""
    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": f"{so_far}Visitor: {said}\n\n" '{"act": "...", "items": [{"thing": "...", "count": 1}], "reply": "..."}'},
    ]

    def attempt():
        data = _json_reply(messages, ERROR, CREATIVE, schema, ANSWER_EFFORT)
        reply = _clean(data.get("reply"), 400) if isinstance(data, dict) else ""
        # "..." is no answer.
        if not _words(reply):
            raise AIFormatError(ERROR)
        act, items = str(data.get("act") or NOTHING), _items(data.get("items"), thing_ids)
        # An act needs something to act on, unless there is nothing to choose from.
        needs = next((a.get("needsThing", True) for a in acts if a["id"] == act), True)
        if act not in act_ids or (needs and not items):
            act = NOTHING
        return {"reply": reply, "act": act, "items": items if act != NOTHING else []}
    return _retry_format(attempt)


def correct(before: str, said: str) -> dict:
    """{better, why}: a more natural way to say it, or two empty strings when it was fine."""
    fine = {"better": "", "why": ""}
    # Nothing to correct in a sentence without English.
    if len(_words(said)) < 2:
        return fine
    schema = _object(natural={"type": "boolean"}, better=STRING, why=STRING)
    messages = [
        {"role": "system", "content": (
            "너는 영어 회화 교사다. 학습자가 방금 한 말을 원어민이 같은 상황에서 같은 뜻으로 할 말로 고쳐 준다. 상대에게 대답하지 마라. 오직 JSON으로만 답한다.\n"
            "- natural: 문법이 맞고 무례하지 않으면 true. 다르게 말할 수도 있다는 까닭만으로 고치지 마라\n"
            "- better: natural이 false일 때 학습자의 말을 고친 영어 문장. 학습자가 하려던 뜻과 낱말, 주어(I, he, she 등)를 지킨다. true면 빈 문자열\n"
            "- why: natural이 false일 때 무엇이 달라졌는지 한국어 한 문장. true면 빈 문자열\n"
            "대문자와 문장 부호만 다른 것은 고치지 않는다."
        )},
        {"role": "user", "content": "상대: Hi! What can I get for you?\n학습자: I want coffee"},
        {"role": "assistant", "content": '{"natural": false, "better": "Can I have a coffee, please?", "why": "주문할 때는 I want보다 Can I have ~, please?가 공손해요."}'},
        {"role": "user", "content": "상대: How was your weekend?\n학습자: She go to park with me"},
        {"role": "assistant", "content": '{"natural": false, "better": "She went to the park with me.", "why": "지난 일이라 go를 went로 쓰고, park 앞에 the를 붙여요."}'},
        {"role": "user", "content": "상대: Can I help you?\n학습자: Can I have two apples and a banana please"},
        {"role": "assistant", "content": '{"natural": true, "better": "", "why": ""}'},
        {"role": "user", "content": f"상대: {_clean(before, 400)}\n학습자: {said}"},
    ]
    error = "고칠 곳을 살펴보지 못했어요."

    def attempt():
        data = _json_reply(messages, error, GRADING, schema, CORRECT_EFFORT)
        if not isinstance(data, dict):
            raise AIFormatError(error)
        return data
    data = _retry_format(attempt)
    better = _clean(data.get("better"), 300)
    mine, theirs = _words(said), _words(better)
    # Only a change of the learner's own sentence counts: not new marks, nor an answer to it.
    kept = sum(word in theirs for word in set(mine)) / len(set(mine))
    # Nobody else than the learner spoke of.
    swapped = any(word in mine and word not in theirs for word in ("he", "she", "they", "we"))
    if swapped or data.get("natural") is True or not theirs or mine == theirs or theirs == _words(before) or kept < 1 / 3:
        return fine
    return {"better": better, "why": _clean(data.get("why"), 200)}
