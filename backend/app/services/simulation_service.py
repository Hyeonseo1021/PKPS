"""Simulations made from a note. The model never writes code or formulas: it either picks one of the
formulas the app already knows (drawn and judged by frontend/src/utils/simFormula.ts), or lists the
parts the note describes, to be put in their places. Whatever the note doesn't back up is dropped,
and a note that suits neither gets no simulation.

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
# Part of simKey: raise it when the prompt or the checks change, so notes are read again.
VERSION = "1"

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


def write_simulation(title: str, text: str, language: str) -> dict | None:
    """{"kind": "formula", "formula"} or {"kind": "place", "title", "parts"}, or None when the note suits neither."""
    lang_rule = "" if language == DEFAULT_LANGUAGE else f" name은 노트에 적힌 {language_name(language)} 표현을 그대로 쓰고, place와 why는 한국어로 써라."
    source = f"{title} {text}"
    # Only formulas the note backs up are offered: a shorter prompt, and no wrong one to pick.
    offered = [key for key in FORMULAS if formula_fits(key, source)]
    kinds = ["parts", "none", *(["formula"] if offered else [])]
    schema = _object(
        kind={"type": "string", "enum": kinds}, formula={"type": "string", "enum": ["none", *offered]}, title=STRING,
        parts={"type": "array", "items": _object(name=STRING, place=STRING, why=STRING)},
    )
    formula_rule = "" if not offered else (
        "- formula: 노트가 아래 공식 가운데 하나를 중심으로 설명할 때. formula에 그 이름을 쓰고 parts는 빈 배열로 둔다\n"
        + "".join(f"  - {key}: {FORMULAS[key][0]}\n" for key in offered)
    )
    messages = [
        {"role": "system", "content": "너는 학습자의 노트를 읽고 직접 해 보는 실험의 재료를 고른다. 노트에 없는 내용은 쓰지 않는다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"노트 제목: {title}\n노트 내용:\n{text[:settings.AI_NOTE_CHARS]}\n\n"
            f"1. kind: 이 노트에 맞는 것을 하나 골라라.\n{formula_rule}"
            f"- parts: 어떤 대상을 이루는 구성 요소나 개념을 {MIN_PARTS}개 이상, 각각의 역할과 함께 설명할 때\n"
            "- none: 일기, 다짐, 할 일, 감상처럼 배울 구성 요소가 없을 때. parts는 빈 배열로 둔다\n\n"
            f"2. parts: kind가 parts일 때만 {MIN_PARTS}~{MAX_PARTS}개를 골라 역할과 짝지어라. 노트에 없으면 지어내지 마라.\n"
            "- name: 노트에 적힌 이름 그대로, 짧게\n"
            "- place: 그것만 하는 일이나 있는 곳(20~40자). 이것만 읽고도 하나로 정해지도록 다른 요소와 구별되는 특징을 넣어라. name이나 다른 요소의 이름은 쓰지 마라\n"
            "- why: place를 되풀이하지 말고, 노트에 있는 까닭이나 특징을 덧붙인 한 문장\n"
            f"3. title: 이 요소들을 묶는 이름(예: 세포의 구조), 20자 이내.{lang_rule}\n"
            '형식: {"kind": "parts", "formula": "none", "title": "...", "parts": [{"name": "...", "place": "...", "why": "..."}]}'
        )},
    ]
    error = "AI가 실험을 올바른 형식으로 보내지 않았어요. 잠시 뒤 다시 시도해 주세요."
    tries = {"n": 0}

    def attempt():
        tries["n"] += 1
        data = _json_reply(messages, error, STRUCTURED, schema)
        if not isinstance(data, dict):
            raise AIFormatError(error)
        if data.get("kind") == "none":
            return None
        formula = str(data.get("formula") or "").strip().lower()
        if data.get("kind") == "formula" and formula in offered:
            return {"kind": "formula", "formula": formula}
        parts = clean_parts(data.get("parts"), source, str(data.get("title") or ""))
        if len(parts) >= MIN_PARTS:
            return {"kind": "place", "title": _clean(data.get("title"), 40) or _clean(title, 40), "parts": parts}
        # Parts of the note that failed the checks are worth one more try; made-up ones are not.
        if tries["n"] == 1 and _named(data.get("parts"), source):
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
