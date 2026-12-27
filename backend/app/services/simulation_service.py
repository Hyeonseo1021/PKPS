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


def _backed(phrase: str, text: str) -> bool:
    """Most words of the phrase come from the note, whatever their endings ("찬물로 식히기": "찬물에 식힌다")."""
    note = _squash(text)
    if _squash(phrase) in note:
        return True
    words = re.findall(r"\w+", phrase.lower())
    return bool(words) and 3 * sum(word[:2] in note for word in words) >= 2 * len(words)


def _rows(raw, keys: tuple[str, str, str], limits: tuple[int, int, int]) -> list[dict]:
    """The complete rows of a list, tidied, with no first or second value given twice."""
    rows: list[dict] = []
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        row = {key: _clean(item.get(key), limit) for key, limit in zip(keys, limits)}
        row = {**row, keys[0]: row[keys[0]].rstrip(" ."), keys[1]: row[keys[1]].rstrip(" .")}
        if all(row.values()) and not any(_squash(row[key]) == _squash(other[key]) for other in rows for key in keys[:2]):
            rows.append(row)
    return rows


def clean_steps(raw, text: str) -> list[dict]:
    """Steps in the order the model gave, each one named in the note."""
    return [row for row in _rows(raw, ("name", "what", "why"), (40, 120, 200)) if _backed(row["name"], text)][:MAX_STEPS]


def clean_cases(raw, text: str) -> list[dict]:
    """Situations with one answer each. The answers of the others are the wrong choices, so all differ."""
    rows = _rows(raw, ("answer", "scene", "why"), (60, 160, 200))
    return [row for row in rows if _backed(row["answer"], text) and _squash(row["answer"]) not in _squash(row["scene"])][:MAX_CASES]


def write_simulation(title: str, text: str, language: str) -> dict | None:
    """{"kind": "formula", "formula"}, {"kind": "place", "title", "parts"}, {"kind": "flow", "title", "steps"} or
    {"kind": "scenario", "title", "cases"}; None when the note suits none of them."""
    lang_rule = "" if language == DEFAULT_LANGUAGE else f" name과 answer는 노트에 적힌 {language_name(language)} 표현을 그대로 쓰고, 나머지는 한국어로 써라."
    source = f"{title} {text}"
    # Only formulas the note backs up are offered: a shorter prompt, and no wrong one to pick.
    offered = [key for key in FORMULAS if formula_fits(key, source)]
    kinds = ["parts", "steps", "cases", "none", *(["formula"] if offered else [])]
    # "note" comes first: asked what the note is, a small model sees a diary; asked for a kind alone, it does not.
    schema = _object(
        note={"type": "string", "enum": ["study", "personal"]},
        kind={"type": "string", "enum": kinds}, formula={"type": "string", "enum": ["none", *offered]}, title=STRING,
        parts={"type": "array", "items": _object(name=STRING, place=STRING, why=STRING)},
        steps={"type": "array", "items": _object(name=STRING, what=STRING, why=STRING)},
        cases={"type": "array", "items": _object(answer=STRING, scene=STRING, why=STRING)},
    )
    formula_rule = "" if not offered else (
        "- formula: 노트가 아래 공식 가운데 하나를 중심으로 설명할 때. formula에 그 이름을 쓴다\n"
        + "".join(f"  - {key}: {FORMULAS[key][0]}\n" for key in offered)
    )
    messages = [
        {"role": "system", "content": "너는 학습자의 노트를 읽고 직접 해 보는 실험의 재료를 고른다. 노트에 없는 내용은 쓰지 않는다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"노트 제목: {title}\n노트 내용:\n{text[:settings.AI_NOTE_CHARS]}\n\n"
            "1. note: 지식을 정리한 노트면 study, 일기, 다짐, 할 일, 감상처럼 개인의 하루나 생각을 적은 노트면 personal.\n"
            f"2. kind: 이 노트에 맞는 것을 하나 골라라. personal이면 none이다.\n{formula_rule}"
            f"- steps: 정해진 순서로 일어나는 과정이나 절차를 {MIN_STEPS}단계 이상 설명할 때\n"
            f"- cases: 상황이나 조건에 따라 무엇을 해야 하는지, 무엇을 골라야 하는지를 {MIN_CASES}가지 이상 설명할 때\n"
            f"- parts: 순서 없이, 어떤 대상을 이루는 구성 요소나 개념을 {MIN_PARTS}개 이상 각각의 역할과 함께 설명할 때\n"
            "- none: 맞는 것이 없을 때\n"
            "아래 parts, steps, cases 가운데 kind로 고른 것만 채우고 나머지는 빈 배열로 둔다. 노트에 없으면 지어내지 마라.\n\n"
            f"3. parts: {MIN_PARTS}~{MAX_PARTS}개\n"
            "- name: 노트에 적힌 이름 그대로, 짧게\n"
            "- place: 그것만 하는 일이나 있는 곳(20~40자). 이것만 읽고도 하나로 정해지도록 다른 요소와 구별되는 특징을 넣어라. name이나 다른 요소의 이름은 쓰지 마라\n"
            "- why: place를 되풀이하지 말고, 노트에 있는 까닭이나 특징을 덧붙인 한 문장\n"
            f"4. steps: 일어나는 순서대로 {MIN_STEPS}~{MAX_STEPS}개\n"
            "- name: 노트의 표현을 쓴 짧은 단계 이름. 번호나 '첫 번째' 같은 순서 표현은 쓰지 마라\n"
            "- what: 그 단계에서 일어나는 일 한 문장\n"
            "- why: 바로 앞 단계 다음에 와야 하는 까닭 한 문장\n"
            f"5. cases: {MIN_CASES}~{MAX_CASES}개\n"
            "- scene: 노트의 조건이 드러나는 구체적인 상황 한두 문장. answer를 드러내지 말고, 다른 answer는 맞지 않게 써라\n"
            "- answer: 그 상황에서 할 일이나 고를 것. 노트의 표현으로 짧게, 서로 다르게\n"
            "- why: 그 상황에 그 answer가 맞는 까닭 한 문장\n"
            f"6. title: 내용을 묶는 이름(예: 세포의 구조), 20자 이내.{lang_rule}"
        )},
    ]
    error = "AI가 실험을 올바른 형식으로 보내지 않았어요. 잠시 뒤 다시 시도해 주세요."
    tries = {"n": 0}

    def attempt():
        tries["n"] += 1
        data = _json_reply(messages, error, STRUCTURED, schema)
        if not isinstance(data, dict):
            raise AIFormatError(error)
        kind = data.get("kind")
        if kind == "none" or data.get("note") == "personal":
            return None
        formula = str(data.get("formula") or "").strip().lower()
        if kind == "formula" and formula in offered:
            return {"kind": "formula", "formula": formula}
        name = _clean(data.get("title"), 40) or _clean(title, 40)
        if kind == "steps":
            steps = clean_steps(data.get("steps"), source)
            if len(steps) >= MIN_STEPS:
                return {"kind": "flow", "title": name, "steps": steps}
        elif kind == "cases":
            cases = clean_cases(data.get("cases"), source)
            if len(cases) >= MIN_CASES:
                return {"kind": "scenario", "title": name, "cases": cases}
        else:
            parts = clean_parts(data.get("parts"), source, str(data.get("title") or ""))
            if len(parts) >= MIN_PARTS:
                return {"kind": "place", "title": name, "parts": parts}
            # Parts of the note that failed the checks are worth one more try; made-up ones are not.
            if not _named(data.get("parts"), source):
                return None
        if tries["n"] == 1:
            raise AIFormatError(error)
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
