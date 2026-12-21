"""The probe: unexplored moons (sub-topics a subject does not cover yet), supplies
(study material for a moon, kept in the moon's supply box) and weak spots (a repair note
and a few explanations for each note or term that keeps going wrong)."""
import re
import uuid
from datetime import datetime, timezone

from app.core.languages import DEFAULT_LANGUAGE, language_name, normalize_language
from app.db.neo4j_client import neo4j_client
from app.services import concept_service, supply_search
from app.services.ai_service import (AIFormatError, AIServiceError, CREATIVE, STRING, STRUCTURED, _array_of,
                                     _json_reply, _object, _plain_text, _retry_format)
from app.services.ai_service import STRINGS as STRINGS_SCHEMA

MAX_CANDIDATES = 5
PER_KIND = 3
KIND_LABEL = {"paper": "논문", "video": "강의 영상", "blog": "블로그", "docs": "공식 문서", "github": "GitHub 예제"}

OWNED_PLANET = "(:Profile {id: $profileId})-[:OWNS]->(p:Planet {id: $planetId})"
OWNED_MOON = "(:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(m:Moon {id: $moonId})"
OWNED_SUPPLY = "(:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_MOON]->(m:Moon)-[:HAS_SUPPLY]->(s:Supply {id: $id})"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _key(name: str) -> str:
    return re.sub(r"[\s\-_·/()]+", "", name.lower())


# ---------- unexplored moons ----------
def planet_context(profile_id: str, planet_id: str) -> dict | None:
    query = (f"MATCH {OWNED_PLANET} OPTIONAL MATCH (p)-[:HAS_MOON]->(m:Moon) "
             "OPTIONAL MATCH (m)-[:HAS_RECORD]->(r:KnowledgeRecord) "
             "WITH p, m, collect(r.title)[..8] AS titles "
             "RETURN p.name AS planet, p.language AS language, collect(CASE WHEN m IS NULL THEN NULL ELSE {name: m.name, titles: titles} END) AS moons")
    with neo4j_client.get_session() as session:
        row = session.run(query, profileId=profile_id, planetId=planet_id).single()
    if not row or row["planet"] is None:
        return None
    try:
        gaps = concept_service.planet_gaps(profile_id, planet_id)
    except Exception:
        gaps = []
    return {"planet": row["planet"], "language": normalize_language(row["language"]), "moons": [m for m in row["moons"] if m], "gaps": gaps}


def pick_new_moons(raw: list, existing: list[str]) -> list[dict]:
    """The model's candidates, minus ones the planet already has (or repeats), at most MAX_CANDIDATES."""
    taken = {_key(n) for n in existing}
    picked = []
    for c in raw if isinstance(raw, list) else []:
        if not isinstance(c, dict):
            continue
        name = str(c.get("name") or "").strip()[:120]
        if not name or _key(name) in taken:
            continue
        taken.add(_key(name))
        try:
            difficulty = min(5, max(1, int(c.get("difficulty") or 3)))
        except (TypeError, ValueError):
            difficulty = 3
        picked.append({"name": name, "why": str(c.get("why") or "").strip()[:300], "difficulty": difficulty})
        if len(picked) == MAX_CANDIDATES:
            break
    return picked


def scout_moons(profile_id: str, planet_id: str) -> dict | None:
    ctx = planet_context(profile_id, planet_id)
    if ctx is None:
        return None
    covered = "\n".join(f"- {m['name']}" + (f" (기록: {', '.join(t for t in m['titles'] if t)})" if m["titles"] else "")
                        for m in ctx["moons"]) or "(아직 없음)"
    lang_rule = ""
    if ctx["language"] != DEFAULT_LANGUAGE:
        lang_rule = f" 이 과목은 {language_name(ctx['language'])} 학습용이므로 주제 이름은 {language_name(ctx['language'])}로 써도 된다."
    item = _object(name=STRING, why=STRING, difficulty={"type": "integer"})
    messages = [
        {"role": "system", "content": "너는 학습 탐사선이다. 한 분야에서 학습자가 아직 다루지 않은 중요한 세부 주제를 찾아낸다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"분야(행성): {ctx['planet']}\n이미 다룬 세부 주제(위성):\n{covered}\n\n"
            + (f"개념 지도에서 이 분야와 이어져 있는데 아직 다룬 기록이 없는 개념: {', '.join(ctx['gaps'])}. 이 빈자리를 우선 고려하라.\n\n"
               if ctx.get("gaps") else "")
            +
            f"이 분야를 제대로 익히려면 꼭 필요한데 아직 없는 세부 주제를 {MAX_CANDIDATES}개 찾아라. "
            "이미 있는 주제와 겹치거나 너무 넓은 것(분야 전체)은 빼라. 지금 다룬 것 바로 다음에 배우기 좋은 순서로. "
            "name은 짧은 주제 이름(한국어, 필요하면 영어 병기), why는 왜 필요한지와 이미 다룬 주제와의 연결을 한 문장으로, "
            f"difficulty는 1(쉬움)~5(최고).{lang_rule}\n"
            '형식: {"moons": [{"name": "...", "why": "...", "difficulty": 3}]}'
        )},
    ]
    error = "탐사선이 위성 후보를 올바른 형식으로 보내지 않았습니다. 다시 보내 보세요."

    def attempt():
        data = _json_reply(messages, error, CREATIVE, _array_of(item, "moons"))
        raw = data.get("moons") if isinstance(data, dict) else data
        picked = pick_new_moons(raw, [m["name"] for m in ctx["moons"]])
        if not picked:
            raise AIFormatError(error)
        return picked
    return {"planet": ctx["planet"], "candidates": _retry_format(attempt)}


# ---------- supplies ----------
def moon_context(profile_id: str, moon_id: str) -> dict | None:
    query = (f"MATCH {OWNED_MOON} OPTIONAL MATCH (m)-[:HAS_SUPPLY]->(s:Supply) "
             "RETURN m.name AS moon, p.name AS planet, collect(s.url) AS urls")
    with neo4j_client.get_session() as session:
        row = session.run(query, profileId=profile_id, moonId=moon_id).single()
    if not row or row["moon"] is None:
        return None
    return {"moon": row["moon"], "planet": row["planet"], "urls": [u for u in row["urls"] if u]}


def search_queries(moon: str, planet: str) -> tuple[str, str]:
    """English and Korean search words for a moon; plain names when the model can't help."""
    fallback = (f"{moon} {planet}", f"{moon} {planet}")
    messages = [
        {"role": "system", "content": "너는 검색어를 만든다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"분야: {planet}\n세부 주제: {moon}\n이 주제의 공부 자료를 찾을 검색어를 만들어라. "
            "en은 영어 전문 용어 2~5단어, ko는 한국어 2~5단어. 따옴표나 설명 없이.\n"
            '형식: {"en": "...", "ko": "..."}'
        )},
    ]
    try:
        data = _json_reply(messages, "검색어 형식 오류", STRUCTURED, _object(en=STRING, ko=STRING))
    except AIServiceError:
        return fallback
    if not isinstance(data, dict):
        return fallback
    en = re.sub(r"[\"'“”]", "", str(data.get("en") or "")).strip()[:80]
    ko = re.sub(r"[\"'“”]", "", str(data.get("ko") or "")).strip()[:80]
    return (en or fallback[0], ko or fallback[1])


def choose_supplies(found: list[dict], kinds: list[str], moon: str, planet: str) -> list[dict]:
    """Up to PER_KIND per kind. The model only picks by number and says why; links stay the searches'."""
    by_kind = {k: [i for i in found if i["kind"] == k] for k in kinds}
    listing, numbered = [], []
    for kind in kinds:
        for item in by_kind[kind][:8]:
            numbered.append(item)
            listing.append(f"{len(numbered)}. [{KIND_LABEL[kind]}] {item['title']} — {item['summary'][:160]}")
    if not numbered:
        return []
    picks: dict[int, str] = {}
    model_ok = False
    messages = [
        {"role": "system", "content": "너는 학습 자료를 고르는 탐사선이다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"분야: {planet}\n세부 주제: {moon}\n찾은 자료:\n" + "\n".join(listing) +
            f"\n\n이 주제를 공부하는 데 실제로 도움이 될 자료만 종류별로 최대 {PER_KIND}개 골라라. 주제와 상관없는 것은 빼라. "
            "reason은 이 자료로 무엇을 얻는지 한국어 한 문장.\n"
            '형식: {"picks": [{"number": 1, "reason": "..."}]}'
        )},
    ]
    try:
        data = _json_reply(messages, "자료 고르기 형식 오류", STRUCTURED,
                           _array_of(_object(number={"type": "integer"}, reason=STRING), "picks"))
        for p in (data.get("picks") if isinstance(data, dict) else data) or []:
            if isinstance(p, dict) and isinstance(p.get("number"), int) and 1 <= p["number"] <= len(numbered):
                picks.setdefault(p["number"], str(p.get("reason") or "").strip()[:300])
        model_ok = True
    except AIServiceError:
        picks = {}
    chosen = []
    for kind in kinds:
        in_kind = [(n, numbered[n - 1]) for n in sorted(picks) if numbered[n - 1]["kind"] == kind][:PER_KIND]
        if not model_ok:  # model unavailable: the searches' own order
            in_kind = [(numbered.index(i) + 1, i) for i in by_kind[kind][:PER_KIND]]
        for n, item in in_kind:
            chosen.append({**item, "reason": picks.get(n, "")})
    return chosen


def scout_supplies(profile_id: str, moon_id: str, kinds: list[str]) -> dict | None:
    ctx = moon_context(profile_id, moon_id)
    if ctx is None:
        return None
    kinds = [k for k in supply_search.KINDS if k in kinds] or list(supply_search.KINDS)
    en, ko = search_queries(ctx["moon"], ctx["planet"])
    found, failed = supply_search.search(kinds, en, ko)
    have = {u.rstrip("/").lower() for u in ctx["urls"]}
    found = [i for i in found if i["url"].rstrip("/").lower() not in have]
    items = choose_supplies(found, kinds, ctx["moon"], ctx["planet"])
    return {"moon": ctx["moon"], "queries": {"en": en, "ko": ko}, "items": items, "failedSources": failed,
            "emptyKinds": [k for k in kinds if not any(i["kind"] == k for i in items)]}


# ---------- the supply box ----------
SUPPLY_FIELDS = ("kind", "title", "url", "source", "summary", "meta", "reason")


def list_supplies(profile_id: str, moon_id: str) -> list[dict]:
    query = f"MATCH {OWNED_MOON}-[:HAS_SUPPLY]->(s:Supply) RETURN s ORDER BY s.addedAt DESC"
    with neo4j_client.get_session() as session:
        return [dict(row["s"]) for row in session.run(query, profileId=profile_id, moonId=moon_id)]


def add_supplies(profile_id: str, moon_id: str, items: list[dict]) -> list[dict] | None:
    now = _now()
    rows = [{**{k: str(item.get(k) or "") for k in SUPPLY_FIELDS}, "id": str(uuid.uuid4()), "moonId": moon_id,
             "done": False, "addedAt": now} for item in items]
    query = (f"MATCH {OWNED_MOON} "
             "OPTIONAL MATCH (m)-[:HAS_SUPPLY]->(old:Supply) WITH m, collect(toLower(old.url)) AS have "
             "UNWIND $rows AS row WITH m, have, row WHERE NOT toLower(row.url) IN have "
             "CREATE (m)-[:HAS_SUPPLY]->(s:Supply) SET s = row RETURN s")
    with neo4j_client.get_session() as session:
        if session.run(f"MATCH {OWNED_MOON} RETURN m.id AS id", profileId=profile_id, moonId=moon_id).single() is None:
            return None
        return [dict(row["s"]) for row in session.run(query, profileId=profile_id, moonId=moon_id, rows=rows)]


def set_supply_done(profile_id: str, supply_id: str, done: bool) -> dict | None:
    with neo4j_client.get_session() as session:
        row = session.run(f"MATCH {OWNED_SUPPLY} SET s.done = $done RETURN s", profileId=profile_id, id=supply_id, done=done).single()
    return dict(row["s"]) if row else None


def delete_supply(profile_id: str, supply_id: str) -> bool:
    with neo4j_client.get_session() as session:
        return session.run(f"MATCH {OWNED_SUPPLY} DETACH DELETE s RETURN count(s) AS n", profileId=profile_id, id=supply_id).single()["n"] > 0


# ---------- weak-spot exploration ----------
MAX_WEAK = 5
SUPPLY_SPOTS = 2
WEAK_KINDS = ["blog", "video", "docs"]

WEAK_RECORD = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet {id: $planetId})-[:HAS_MOON]->(m:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord {id: $id}) "
               "RETURN r.title AS title, coalesce(r.content, r.summary, '') AS text, m.id AS moonId, m.name AS moon")
WEAK_TERM = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet {id: $planetId})-[:HAS_TERM]->(t:Term {id: $id}) "
             "RETURN t.term AS title, t.definition + CASE WHEN coalesce(t.example, '') = '' THEN '' ELSE ' 예: ' + t.example END AS text, "
             "t.moonId AS moonId, '' AS moon")


def weak_material(profile_id: str, planet_id: str, spots: list[dict]) -> tuple[str, str, list[dict]]:
    """The planet's name and language, and each weak spot's own text (ones not on this planet are dropped)."""
    with neo4j_client.get_session() as session:
        planet = session.run(f"MATCH {OWNED_PLANET} RETURN p.name AS name, p.language AS language",
                             profileId=profile_id, planetId=planet_id).single()
        if not planet:
            return "", DEFAULT_LANGUAGE, []
        found = []
        for spot in spots[:MAX_WEAK]:
            row = session.run(WEAK_RECORD if spot["kind"] == "record" else WEAK_TERM,
                              profileId=profile_id, planetId=planet_id, id=spot["id"]).single()
            if row:
                found.append({**spot, "title": row["title"] or "", "text": _plain(row["text"]), "moonId": row["moonId"], "moon": row["moon"]})
    # From the concept map: weak ideas that must come first may be the real cause.
    for spot in found:
        try:
            spot["roots"] = concept_service.weak_prerequisites(profile_id, spot["kind"], spot["id"])
        except Exception:
            spot["roots"] = []
    return planet["name"], normalize_language(planet["language"]), found


def _plain(text: str | None) -> str:
    return _plain_text(text or "")[:4000]


def _roots_text(roots: list[dict]) -> str:
    return ", ".join("%s(이해도 %d%%)" % (r["name"], int(r["mastery"])) for r in roots)


def reinforce(spot: dict, planet: str, language: str) -> dict | None:
    """A short repair note for one weak spot: where it likely went wrong, what to hold on to,
    a memory hook and one question to check it. None when the model can't answer in shape."""
    what = "노트" if spot["kind"] == "record" else "용어 카드"
    lang_rule = "" if language == DEFAULT_LANGUAGE else (
        f" 학습 언어가 {language_name(language)}이므로 확인 문제와 정답은 {language_name(language)}로, 나머지는 한국어로 써라.")
    schema = _object(gap=STRING, points=STRINGS_SCHEMA, hook=STRING, question=STRING, answer=STRING)
    messages = [
        {"role": "system", "content": "너는 학습자의 약점을 메우는 보급 탐사선이다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"과목: {planet}\n약한 {what}: {spot['title']}\n왜 약점인지: {', '.join(spot.get('reasons') or []) or '자주 틀림'}\n"
            f"내용:\n{spot['text'] or spot['title']}\n\n"
            + (f"개념 지도상 먼저 알아야 하는데 학습자가 아직 약한 개념: {_roots_text(spot['roots'])}. "
               "막힌 원인이 여기 있을 수 있으면 gap에서 짚어 줘라.\n" if spot.get("roots") else "")
            + "이 내용을 학습자가 왜 헷갈렸을지 짚고 다시 잡아 줘라. 내용에 없는 사실은 지어내지 마라. "
            "gap: 헷갈리기 쉬운 지점 한 문장, points: 꼭 붙잡을 핵심 2~3개(각 한 문장), "
            "hook: 오래 기억할 비유나 연상 한 문장, question: 이해를 확인하는 짧은 질문 하나, answer: 그 정답 한두 문장."
            f"{lang_rule}\n"
            '형식: {"gap": "...", "points": ["...", "..."], "hook": "...", "question": "...", "answer": "..."}'
        )},
    ]
    try:
        data = _json_reply(messages, "보강 메모 형식 오류", STRUCTURED, schema)
    except AIServiceError:
        return None
    if not isinstance(data, dict):
        return None
    points = [str(p).strip()[:300] for p in (data.get("points") or []) if isinstance(p, str) and p.strip()][:3]
    note = {k: str(data.get(k) or "").strip()[:400] for k in ("gap", "hook", "question", "answer")}
    if not points and not note["gap"]:
        return None
    return {**note, "points": points}


def weak_supplies(spot: dict, planet: str) -> list[dict]:
    """A few explanations from the web for one weak spot: at most one of each kind, in search order."""
    en, ko = search_queries(spot["title"], planet)
    found, _ = supply_search.search(WEAK_KINDS, en, ko)
    picked = []
    for kind in WEAK_KINDS:
        first = next((i for i in found if i["kind"] == kind), None)
        if first:
            picked.append({**first, "reason": ""})
    return picked


def scout_weak(profile_id: str, planet_id: str, spots: list[dict]) -> dict | None:
    planet, language, found = weak_material(profile_id, planet_id, spots)
    if not planet:
        return None
    report, failed = [], 0
    for index, spot in enumerate(found):
        note = reinforce(spot, planet, language)
        if note is None:
            failed += 1
        supplies = []
        if index < SUPPLY_SPOTS:
            try:
                supplies = weak_supplies(spot, planet)
            except Exception:  # a search going wrong must not lose the notes
                supplies = []
        report.append({"kind": spot["kind"], "id": spot["id"], "title": spot["title"], "reasons": spot.get("reasons") or [],
                       "moonId": spot["moonId"], "note": note, "supplies": supplies,
                       "roots": [{"name": r["name"], "mastery": int(r["mastery"])} for r in spot.get("roots") or []]})
    if found and failed == len(found):
        raise AIServiceError("탐사선이 보강 메모를 만들지 못했습니다. LM Studio 서버와 모델 상태를 확인해 주세요.")
    return {"planet": planet, "spots": report}
