"""Simulations made from a note. The model never writes code or formulas: it either picks one of the
formulas the app already knows (drawn and judged by frontend/src/utils/simFormula.ts), or lists what
the note describes: parts to put in their places, steps to put in order, or situations to answer.
Whatever the note doesn't back up is dropped, and a note that suits none gets no simulation.

Made once per version of the note and kept on it (simSpec, simKey), including "none".
"""
import hashlib
import json
import re

from app.core.config import settings
from app.core.languages import DEFAULT_LANGUAGE, language_name, normalize_language
from app.db.neo4j_client import neo4j_client
from app.services.ai_service import AIFormatError, STRING, STRUCTURED, _json_reply, _object, _plain_text, _retry_format

MIN_PARTS, MAX_PARTS = 4, 6
MIN_STEPS, MAX_STEPS = 3, 6
MIN_CASES, MAX_CASES = 3, 5
# Part of simKey: raise it when the prompt or the checks change, so notes are read again.
VERSION = "2"

# id: (what the model is told, the words for each quantity). A formula counts only when the note
# speaks of its quantities. The ids are the ones in simFormula.ts (checked by its tests).
FORMULAS: dict[str, tuple[str, tuple[tuple[str, ...], ...]]] = {
    "ohm": ("옴의 법칙: 전류 = 전압 ÷ 저항", (("전류", "current"), ("전압", "voltage"), ("저항", "resistance"))),
    "power": ("전력 = 전압 × 전류", (("전력", "electric power"), ("전압", "voltage"), ("전류", "current"))),
    "speed": ("거리 = 속력 × 시간", (("거리", "distance"), ("속력", "속도", "speed", "velocity"), ("시간", "time"))),
    "newton": ("뉴턴의 제2법칙: 가속도 = 힘 ÷ 질량", (("가속도", "acceleration"), ("힘", "force"), ("질량", "mass"))),
    "kinetic": ("운동 에너지 = ½ × 질량 × 속력²", (("운동에너지", "kineticenergy"), ("질량", "mass"), ("속력", "속도", "speed", "velocity"))),
    "potential": ("위치 에너지 = 질량 × 중력 가속도 × 높이", (("위치에너지", "potentialenergy"), ("질량", "mass"), ("높이", "height"))),
    "density": ("밀도 = 질량 ÷ 부피", (("밀도", "density"), ("질량", "mass"), ("부피", "volume"))),
    "pressure": ("압력 = 힘 ÷ 넓이", (("압력", "pressure"), ("힘", "force"), ("넓이", "면적", "area"))),
    "wave": ("파동의 속력 = 진동수 × 파장", (("파동", "파의", "wave"), ("진동수", "주파수", "frequency"), ("파장", "wavelength"))),
    "gas": ("이상 기체: 압력 = 몰수 × 기체 상수 × 온도 ÷ 부피", (("압력", "pressure"), ("온도", "temperature"), ("부피", "volume"), ("기체", "gas"))),
    "heat": ("열량 = 비열 × 질량 × 온도 변화", (("열량", "heat"), ("비열", "specificheat"), ("온도", "temperature"))),
    "molarity": ("몰 농도 = 몰수 ÷ 용액의 부피", (("몰농도", "molarity"), ("몰수", "몰", "mole"), ("부피", "용액", "volume", "solution"))),
    "interest": ("단리 이자 = 원금 × 이율 × 기간", (("이자", "interest"), ("원금", "principal"), ("이율", "금리", "이자율", "rate"))),
    "revenue": ("매출 = 가격 × 판매량", (("매출", "수입", "revenue"), ("가격", "단가", "price"), ("판매량", "수량", "quantity"))),
    "transfer": ("전송 시간 = 데이터 크기 ÷ 대역폭", (("전송", "transfer"), ("대역폭", "전송속도", "bandwidth"), ("크기", "용량", "size"))),
    "cputime": ("CPU 실행 시간 = 명령어 수 × CPI ÷ 클럭 속도", (("명령어", "instruction"), ("cpi", "명령어당사이클"), ("클럭", "클록", "clock"))),
}

RECORD = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(m:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord {id: $id}) "
          "WHERE coalesce(r.sourceType, '') <> 'Memo' "
          "RETURN r.id AS id, r.title AS title, coalesce(r.summary, '') AS summary, coalesce(r.content, '') AS content, "
          "r.simSpec AS spec, r.simKey AS key, p.language AS language, m.id AS moonId")


def _squash(text) -> str:
    return re.sub(r"\s+", "", str(text or "")).lower()


def _clean(text, limit: int) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()[:limit]


def formula_fits(formula: str, text: str) -> bool:
    """The note names at least all but one of the formula's quantities (and never fewer than two)."""
    if formula not in FORMULAS:
        return False
    groups = FORMULAS[formula][1]
    note = _squash(text)
    named = sum(any(_squash(word) in note for word in words) for words in groups)
    return named >= max(2, len(groups) - 1)


def _named(raw, text: str) -> bool:
    """At least half of the listed parts are words of the note. A diary turned into made-up parts is not."""
    note = _squash(text)
    names = [_squash(item.get("name")) for item in raw if isinstance(item, dict)] if isinstance(raw, list) else []
    return 2 * sum(bool(name) and name in note for name in names) >= len(names)


def clean_parts(raw, text: str, title: str = "") -> list[dict]:
    """The parts that can be played: named in the note, each with its own place that doesn't name it."""
    note = _squash(text)
    names = [n for n in (_squash(item.get("name")) for item in raw if isinstance(item, dict)) if n] if isinstance(raw, list) else []
    parts: list[dict] = []
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        part = {"name": _clean(item.get("name"), 40), "place": _clean(item.get("place"), 80), "why": _clean(item.get("why"), 200)}
        name, place, why = (_squash(part[key]) for key in ("name", "place", "why"))
        # "프로그램과 데이터 저장" fits RAM and SSD alike. The reason usually has what tells them apart.
        if 0 < len(place) < 15 and 1.5 * len(place) <= len(why) and len(part["why"]) <= 80 and not any(n in why for n in names):
            part["place"], place = part["why"], why
        part["place"] = part["place"].rstrip(" .")
        if not name or not place or not part["why"] or name not in note or name in place:
            continue
        if any(name == _squash(p["name"]) or place == _squash(p["place"]) for p in parts):
            continue
        parts.append(part)
    # A place that names another part would give that one away too.
    parts = [p for p in parts if not any(_squash(o["name"]) in _squash(p["place"]) for o in parts)]
    # The whole ("전기 회로" of "전기 회로의 구성 요소") is no part of itself.
    inner = [p for p in parts if _squash(p["name"]) not in _squash(title)]
    return (inner if len(inner) >= MIN_PARTS else parts)[:MAX_PARTS]


# "월요일", "3일 차", "오전 9시": a plan or a diary, not steps of a process.
DAY = re.compile(r"([월화수목금토일]요일|평일|주말|오늘|내일|어제|아침|점심|저녁|오전|오후|\d+(일|시|월|주)(차)?$)")


# A condition that always holds.
ALWAYS = re.compile(r"(어느|어떤|모든|항상|언제나|무조건)")


def _backed(phrase: str, text: str) -> bool:
    """Most words of the phrase come from the note, whatever their endings ("찬물로 식히기": "찬물에 식힌다")."""
    note = _squash(text)
    if _squash(phrase) in note:
        return True
    words = re.findall(r"\w+", phrase.lower())
    return bool(words) and 3 * sum(word[:2] in note for word in words) >= 2 * len(words)


def _rows(raw, keys: tuple[str, ...], limits: tuple[int, ...]) -> list[dict]:
    """The complete rows of a list, tidied, with no first or second value given twice."""
    rows: list[dict] = []
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        row = {key: _clean(item.get(key), limit) for key, limit in zip(keys, limits)}
        row[keys[0]] = row[keys[0]].rstrip(" .")
        if all(row.values()) and not any(_squash(row[key]).rstrip(".") == _squash(other[key]).rstrip(".") for other in rows for key in keys[:2]):
            rows.append(row)
    return rows


def clean_steps(raw, text: str) -> list[dict]:
    """Steps in the order the model gave, each one named in the note."""
    rows = _rows(raw, ("name", "what", "why"), (40, 120, 200))
    # A step is often named in other words than the note's, so what happens in it counts as well.
    return [row for row in rows if not DAY.match(_squash(row["name"])) and (_backed(row["name"], text) or _backed(row["what"], text))][:MAX_STEPS]


def clean_cases(raw, text: str) -> list[dict]:
    """Cases the note states: a sentence of it (why), with its condition (when) and its answer both taken from
    that sentence. The scene is the model's own, so the condition is shown with it. The answers of the
    other cases are the wrong choices, so all differ and none is part of another."""
    items = [{**item, "why": item.get("rule")} for item in raw if isinstance(item, dict)] if isinstance(raw, list) else []
    cases = []
    for row in _rows(items, ("answer", "when", "scene", "why"), (60, 100, 160, 200)):
        answer, when = _squash(row["answer"]), _squash(row["when"])
        # "어느 경우든 ..." is right in every case, so it can't be the answer to one.
        if ALWAYS.match(row["when"]) or answer in when or answer in _squash(row["scene"]):
            continue
        if _backed(row["why"], text) and _backed(row["answer"], row["why"]) and _backed(row["when"], row["why"]):
            cases.append(row)
    answers = [_squash(case["answer"]) for case in cases]
    return [case for case, own in zip(cases, answers) if not any(own != other and own in other for other in answers)][:MAX_CASES]


SYSTEM = "너는 학습자의 노트를 읽고 직접 해 보는 실험의 재료를 고른다. 노트에 없는 내용은 쓰지 않는다. 오직 JSON으로만 답한다."
FORMAT_ERROR = "AI가 실험을 올바른 형식으로 보내지 않았어요. 잠시 뒤 다시 시도해 주세요."

# What the model is asked for once the kind is known: the fields of an item, and how to write them.
ASK: dict[str, tuple[tuple[str, ...], str]] = {
    "parts": (("name", "place", "why"), (
        f"노트가 설명하는 구성 요소나 개념을 {MIN_PARTS}~{MAX_PARTS}개 골라 역할과 짝지어라.\n"
        "- name: 노트에 적힌 이름 그대로, 짧게\n"
        "- place: 그것만 하는 일이나 있는 곳(20~40자). 이것만 읽고도 하나로 정해지도록 다른 요소와 구별되는 특징을 넣어라. name이나 다른 요소의 이름은 쓰지 마라\n"
        "- why: place를 되풀이하지 말고, 노트에 있는 까닭이나 특징을 덧붙인 한 문장")),
    "steps": (("name", "what", "why"), (
        f"노트가 설명하는 과정을 일어나는 순서대로 {MIN_STEPS}~{MAX_STEPS}단계로 나누어라. 처음과 마지막 단계를 빠뜨리지 말고, 거의 동시에 일어나는 일은 한 단계로 합쳐라.\n"
        "- name: 그 단계에서 하는 일을 나타내는 짧은 이름. 노트의 낱말을 쓰고, 번호나 '첫 번째', '마지막' 같은 순서 표현은 쓰지 마라\n"
        "- what: 그 단계에서 일어나는 일 한 문장\n"
        "- why: 바로 앞 단계가 끝나야 이 단계를 할 수 있는 까닭 한 문장\n"
        '예(빵 만들기): {"name": "발효", "what": "반죽을 따뜻한 곳에 두어 부풀린다.", "why": "반죽이 있어야 효모가 부풀릴 수 있다."}')),
    "cases": (("rule", "when", "answer", "scene"), (
        f"노트에서 '어떤 때는 무엇을 한다(쓴다)'고 말하는 문장을 {MIN_CASES}~{MAX_CASES}개 골라라. 서로 다른 경우여야 하고, 언제나 지켜야 하는 일이나 묶음 설명은 빼라.\n"
        "- rule: 그 문장을 노트에서 그대로 옮긴 것\n"
        "- when: rule에서 조건 부분만 그대로 옮긴 것\n"
        "- answer: rule에서 그때 하거나 쓰는 것만 그대로 옮긴 것. 조건을 바꿔 말하지 마라\n"
        "- scene: when을 실제로 겪는 짧은 장면 한 문장. 누가 어디서 무엇을 겪는지만 쓰고, answer의 낱말이나 다른 경우의 조건은 넣지 마라\n"
        '예: {"rule": "식용유에 불이 붙으면 K급 소화기를 쓴다.", "when": "식용유에 불이 붙으면", "answer": "K급 소화기", "scene": "식당 주방에서 튀김을 하던 냄비에 불길이 올랐다."}')),
}


def _ask(note: str, request: str, schema: dict) -> dict:
    data = _json_reply([{"role": "system", "content": SYSTEM}, {"role": "user", "content": f"{note}\n\n{request}"}], FORMAT_ERROR, STRUCTURED, schema)
    if not isinstance(data, dict):
        raise AIFormatError(FORMAT_ERROR)
    return data


def _choose(note: str, source: str) -> str | None:
    """"parts", "steps", "cases" or a formula id; None for a diary, a plan and the like."""
    # Only formulas the note backs up are offered: a shorter prompt, and no wrong one to pick.
    offered = [key for key in FORMULAS if formula_fits(key, source)]
    kinds = [*offered, "steps", "cases", "parts"]
    request = (
        "이 노트로 어떤 실험을 만들지 골라라.\n"
        "1. note: 지식을 정리한 노트면 study. 일기, 다짐, 감상, 요일별 계획이나 할 일 목록처럼 개인의 일을 적은 노트면 personal.\n"
        "2. kind: 노트의 중심 내용에 가장 가까운 것 하나.\n"
        + "".join(f"- {key}: 노트가 이 공식을 중심으로 설명할 때. {FORMULAS[key][0]}\n" for key in offered)
        + "- steps: 정해진 순서로 일어나는 과정이나 절차를 설명할 때\n"
        "- cases: 상황이나 조건에 따라 무엇을 하거나 고르거나 쓰는지 설명할 때\n"
        "- parts: 순서 없이, 구성 요소나 개념이 각각 맡은 역할을 설명할 때"
    )
    data = _ask(note, request, _object(note={"type": "string", "enum": ["study", "personal"]}, kind={"type": "string", "enum": kinds}))
    if data.get("note") == "personal":
        return None
    if data.get("kind") not in kinds:
        raise AIFormatError(FORMAT_ERROR)
    return data["kind"]


def write_simulation(title: str, text: str, language: str) -> dict | None:
    """{"kind": "formula", "formula"}, {"kind": "place", "title", "parts"}, {"kind": "flow", "title", "steps"} or
    {"kind": "scenario", "title", "cases"}; None when the note suits none of them.

    Asked in two turns, the kind and then its items: a small local model asked for both at once
    filled in every list and mixed up the kinds."""
    note, source = f"노트 제목: {title}\n노트 내용:\n{text[:settings.AI_NOTE_CHARS]}", f"{title} {text}"
    kind = _retry_format(lambda: _choose(note, source))
    if kind is None:
        return None
    if kind in FORMULAS:
        return {"kind": "formula", "formula": kind}

    fields, how = ASK[kind]
    # What the learner sees as the word to know, kept in the language of the note.
    term = "answer" if kind == "cases" else "name"
    lang_rule = "" if language == DEFAULT_LANGUAGE else f"\n{term} 값은 노트에 적힌 {language_name(language)} 표현을 그대로 쓰고, 나머지는 한국어로 써라."
    request = f"{how}\n노트에 없으면 지어내지 마라. title에는 내용을 묶는 이름을 20자 이내로 써라.{lang_rule}"
    schema = _object(title=STRING, **{kind: {"type": "array", "items": _object(**{field: STRING for field in fields})}})
    tries = {"n": 0}

    def attempt():
        tries["n"] += 1
        data = _ask(note, request, schema)
        name, raw = _clean(data.get("title"), 40) or _clean(title, 40), data.get(kind)
        if kind == "steps":
            made, enough = {"kind": "flow", "title": name, "steps": clean_steps(raw, source)}, MIN_STEPS
        elif kind == "cases":
            made, enough = {"kind": "scenario", "title": name, "cases": clean_cases(raw, source)}, MIN_CASES
        else:
            made, enough = {"kind": "place", "title": name, "parts": clean_parts(raw, source, name)}, MIN_PARTS
        if len(made[kind]) >= enough:
            return made
        # Items that failed the checks are worth one more try; made-up parts are not.
        if tries["n"] == 1 and (kind != "parts" or _named(raw, source)):
            raise AIFormatError(FORMAT_ERROR)
        return None
    return _retry_format(attempt)


def for_record(profile_id: str, record_id: str, fresh: bool = False) -> dict | None:
    """{recordId, title, moonId, simulation}; simulation is None for a note that suits none. None: no such note."""
    with neo4j_client.get_session() as session:
        row = session.run(RECORD, profileId=profile_id, id=record_id).single()
    if not row:
        return None
    found = {"recordId": row["id"], "title": row["title"], "moonId": row["moonId"]}
    text = f"{row['summary'].strip()}\n\n{_plain_text(row['content'])}".strip()
    key = hashlib.sha1(f"{VERSION}\n{row['title']}\n{text}".encode("utf-8")).hexdigest()[:16]
    if not fresh and row["key"] == key and row["spec"]:
        try:
            return {**found, "simulation": json.loads(row["spec"])}
        except ValueError:
            pass
    simulation = write_simulation(row["title"] or "", text or row["title"] or "", normalize_language(row["language"]))
    with neo4j_client.get_session() as session:
        session.run("MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord {id: $id}) "
                    "SET r.simSpec = $spec, r.simKey = $key", profileId=profile_id, id=record_id, spec=json.dumps(simulation, ensure_ascii=False), key=key).consume()
    return {**found, "simulation": simulation}
