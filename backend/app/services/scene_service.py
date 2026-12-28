"""People of a scene in the simulation lab who are talked to in the language being learned.

The model only understands and answers: it picks one of the things the person can do from a list the
scene sends along. What then happens (prices, money, who walks where) is worked out by the app
(frontend/src/utils/simTown.ts), so nothing the model makes up can change the scene.
"""
import re

from app.services.ai_service import AIFormatError, CREATIVE, STRING, _json_reply, _object, _retry_format

ERROR = "상대가 알아듣지 못했어요. 다시 한번 말해 주세요."
NOTHING = "none"
MAX_COUNT = 9


def _clean(text, limit: int) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()[:limit]


def _same(a: str, b: str) -> bool:
    """The same sentence but for capitals and marks: no correction worth showing."""
    return re.sub(r"[\W_]+", "", a).lower() == re.sub(r"[\W_]+", "", b).lower()


def answer(name: str, role: str, facts: list[str], acts: list[dict], things: list[dict], history: list[dict], said: str) -> dict:
    """{reply, act, thing, count, better, why}. act is "none" when the person only talks."""
    act_ids, thing_ids = [a["id"] for a in acts], [t["id"] for t in things]
    schema = _object(
        reply=STRING, act={"type": "string", "enum": [NOTHING, *act_ids]}, thing={"type": "string", "enum": [NOTHING, *thing_ids]},
        count={"type": "integer"}, better=STRING, why=STRING,
    )
    can = _lines(f"{a['id']}: {a['when']}" for a in acts)
    have = _lines(f"{t['id']}: {t['name']}" for t in things)
    system = (
        f"You play {name} in a small English-speaking town. {role}\n"
        "A visitor who is learning English talks to you. Stay in character. Answer in simple, natural spoken English, one or two short sentences.\n"
        f"What is true right now:\n{_lines(facts)}\n"
        f"What you can do (act):\n{can}\n"
        f"- {NOTHING}: when you only talk, answer a question or ask one back\n"
        f"Things (thing):\n{have}\n"
        "Rules:\n"
        "- Go by exactly what the visitor said, not by what they probably meant. If they name the wrong thing, act on the thing they named.\n"
        f"- If you can't tell what they want, use act {NOTHING} and ask. Never act on a mere question such as a price.\n"
        "- Say only what fits your act. Never invent goods, prices, times or places.\n"
        "- If they speak a language other than English, say kindly that you only understand English.\n"
        "Then help the learner, about the visitor's last sentence only:\n"
        "- better: if it has a mistake or sounds unnatural, the whole sentence as a native speaker would say it; otherwise an empty string. Ignore capitals and punctuation.\n"
        "- why: if better is not empty, one short sentence in Korean on what changed; otherwise an empty string.\n"
        "Reply with JSON only."
    )
    talk = "\n".join((name if turn["who"] == "them" else "Visitor") + ": " + _clean(turn["text"], 400) for turn in history)
    so_far = f"So far:\n{talk}\n\n" if talk else ""
    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": f"{so_far}Visitor: {said}\n\n"
                                    '{"reply": "...", "act": "...", "thing": "...", "count": 1, "better": "...", "why": "..."}'},
    ]

    def attempt():
        data = _json_reply(messages, ERROR, CREATIVE, schema)
        reply = _clean(data.get("reply"), 400) if isinstance(data, dict) else ""
        if not reply:
            raise AIFormatError(ERROR)
        act, thing = str(data.get("act") or NOTHING), str(data.get("thing") or NOTHING)
        # An act needs something to act on, unless there is nothing to choose from.
        needs = next((a.get("needsThing", True) for a in acts if a["id"] == act), True)
        if act not in act_ids or (needs and thing not in thing_ids):
            act = NOTHING
        count = data.get("count")
        count = count if isinstance(count, int) and not isinstance(count, bool) else 1
        better = _clean(data.get("better"), 300)
        if _same(better, said):
            better = ""
        return {
            "reply": reply, "act": act, "thing": thing if act != NOTHING and thing in thing_ids else NOTHING, "count": min(MAX_COUNT, max(1, count)),
            "better": better, "why": _clean(data.get("why"), 200) if better else "",
        }
    return _retry_format(attempt)


def _lines(items) -> str:
    return "\n".join(f"- {item}" for item in items) or "- nothing"
