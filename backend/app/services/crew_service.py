"""Training robot repair: a training robot that learned one of the learner's notes explains it
back, with one or two plausible misconceptions slipped in as malfunctions. The learner finds the wrong sentences and fixes them.

Lessons are kept in memory only (the answers never go to the screen before grading); a
restart simply drops lessons in progress.
"""
import random
import re
import threading
import time
import uuid

from app.core.languages import DEFAULT_LANGUAGE, language_name, normalize_language
from app.db.neo4j_client import neo4j_client
from app.services import achievement_service, concept_service
from app.services.ai_service import AIServiceError, STRING, STRUCTURED, _array_of, _json_reply, _object, _plain_text

MIN_SENTENCES, MAX_SENTENCES = 4, 7
MAX_LESSONS = 40
LESSON_TTL = 3 * 60 * 60

RECORD = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(m:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord {id: $id}) "
          "RETURN r.id AS id, r.title AS title, coalesce(r.content, r.summary, '') AS text, "
          "m.id AS moonId, m.name AS moon, p.id AS planetId, p.name AS planet, p.language AS language")
MOON_RECORDS = ("MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(m:Moon {id: $moonId})-[:HAS_RECORD]->(r:KnowledgeRecord) "
                "WHERE coalesce(r.sourceType, '') <> 'Memo' "
                "RETURN r.id AS id, coalesce(r.understandingLevel, 0) AS understanding")

_lessons: dict[str, dict] = {}
_lock = threading.Lock()


def _keep(lesson: dict) -> str:
    lesson_id = uuid.uuid4().hex
    now = time.time()
    with _lock:
        for key in [k for k, v in _lessons.items() if now - v["at"] > LESSON_TTL]:
            _lessons.pop(key, None)
        while len(_lessons) >= MAX_LESSONS:
            _lessons.pop(min(_lessons, key=lambda k: _lessons[k]["at"]))
        _lessons[lesson_id] = {**lesson, "at": now}
    return lesson_id


def _lesson(profile_id: str, lesson_id: str) -> dict | None:
    with _lock:
        lesson = _lessons.get(lesson_id)
    return lesson if lesson and lesson["profileId"] == profile_id else None


def pick_record(profile_id: str, moon_id: str, rand=random.random) -> str | None:
    """A note of the moon to teach, the less understood the likelier."""
    with neo4j_client.get_session() as session:
        rows = [dict(r) for r in session.run(MOON_RECORDS, profileId=profile_id, moonId=moon_id)]
    if not rows:
        return None
    weights = [1 + (100 - max(0, min(100, int(r["understanding"])))) / 25 for r in rows]
    point = rand() * sum(weights)
    for row, weight in zip(rows, weights):
        point -= weight
        if point <= 0:
            return row["id"]
    return rows[-1]["id"]


def load_record(profile_id: str, record_id: str) -> dict | None:
    with neo4j_client.get_session() as session:
        row = session.run(RECORD, profileId=profile_id, id=record_id).single()
    if not row:
        return None
    record = dict(row)
    record["terms"] = key_terms(record["text"] or "")
    record["text"] = _plain_text(record["text"] or "")[:4000]
    record["language"] = normalize_language(record["language"])
    return record


def confusions(profile_id: str, record_id: str) -> list[str]:
    """Pairs from the concept map that are easy to mix up: good places for a misconception."""
    try:
        relations = concept_service.relations_of_record(profile_id, record_id)
    except Exception:
        return []
    pairs = [f"{r['from']} ↔ {r['to']}" for r in relations if r.get("kind") == "contrasts"]
    pairs += [concept_service.relation_prompt(r) for r in relations if r.get("kind") in ("prerequisite", "is_a", "part_of")]
    return pairs[:6]


def _sentence(text) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()[:400]


# Misconceptions are made by changing one key word of a correct sentence, not by the model: a
# small model asked to slip in mistakes mostly rewords correct sentences and calls them wrong.
# Opposites first (the commonest real mistakes), longer words before the words inside them.
OPPOSITES = [
    ("반대 방향", "같은 방향"), ("앞쪽", "뒤쪽"), ("앞으로", "뒤로"), ("출력층", "입력층"), ("순전파", "역전파"),
    ("과적합", "과소적합"), ("증가", "감소"), ("커지", "작아지"), ("커진", "작아진"), ("늘어나", "줄어들"), ("늘어난", "줄어든"),
    ("높아", "낮아"), ("높은", "낮은"), ("최대", "최소"), ("많은", "적은"), ("많아", "적어"), ("먼저", "나중에"), ("처음", "마지막"),
    ("마지막", "처음"), ("더한", "뺀"), ("더하", "빼"), ("곱한", "나눈"), ("제곱", "절댓값"), ("절댓값", "제곱"), ("희소", "조밀"),
    ("크면", "작으면"), ("클수록", "작을수록"), ("세진다", "약해진다"), ("양수", "음수"), ("이전", "다음"), ("출력", "입력"),
    ("increase", "decrease"), ("larger", "smaller"), ("higher", "lower"), ("before", "after"), ("forward", "backward"),
    ("input", "output"), ("output", "input"), ("more", "less"), ("maximum", "minimum"), ("positive", "negative"),
]
# Both directions, except one-letter words (too likely to sit inside other words).
OPPOSITES += [(b, a) for a, b in OPPOSITES if len(a) > 1 and len(b) > 1 and (b, a) not in OPPOSITES]


def _has_final(word: str) -> bool | None:
    """Whether a word ends in a Hangul syllable with a final consonant (None: not Hangul)."""
    code = ord(word.strip()[-1]) - 0xAC00 if word.strip() else -1
    return code % 28 != 0 if 0 <= code < 11172 else None


def why_text(said: str, right: str) -> str:
    """"'A'가 아니라 'B'예요." with the particles that fit A and B."""
    a = {True: "이", False: "가", None: "이(가)"}[_has_final(said)]
    b = {True: "이에요", False: "예요", None: "이에요"}[_has_final(right)]
    return f"'{said}'{a} 아니라 '{right}'{b}."


def key_terms(html: str) -> list[str]:
    """The words the note marks as important (bold), for swapping one key term for another."""
    found = [re.sub(r"\s+", " ", _plain_text(m)).strip() for m in re.findall(r"<(?:b|strong)\b[^>]*>(.*?)</(?:b|strong)>", html or "", flags=re.I | re.S)]
    out: list[str] = []
    for term in found:
        if 1 < len(term) <= 30 and term not in out:
            out.append(term)
    return out[:20]


def clean_sentences(data) -> list[str] | None:
    """The model's correct explanation: 4~7 distinct sentences, or None."""
    if isinstance(data, dict):
        data = data.get("sentences")
    if not isinstance(data, list):
        return None
    out: list[str] = []
    for item in data:
        text = _sentence(item.get("text") if isinstance(item, dict) else item)
        if text and text not in out:
            out.append(text)
    out = out[:MAX_SENTENCES]
    return out if len(out) >= MIN_SENTENCES else None


def corrupt(sentence: str, terms: list[str], rand=random.random) -> tuple[str, str, str] | None:
    """One plausible mistake in a correct sentence: (wrong sentence, what it says, what is right).
    An opposite word, or a key term of the note swapped for another of its key terms."""
    lower = sentence.lower()
    choices: list[tuple[str, str]] = []
    for a, b in OPPOSITES:
        # Skip a swap whose new word is already in the sentence ("출력을 넣어 … 출력을 계산"): it gives itself away.
        if a.lower() in lower and b.lower() not in lower:
            choices.append((a, b))
    inside = [t for t in terms if t in sentence]
    outside = [t for t in terms if t not in sentence and not any(t in i or i in t for i in inside)]
    for a in inside:
        for b in outside:
            if b.lower() in lower:
                continue
            choices.append((a, b))
    if not choices:
        return None
    # Opposites are the likelier slip; with several, pick one at random.
    opposites = [c for c in choices if c in OPPOSITES]
    pool = opposites or choices
    a, b = pool[min(len(pool) - 1, int(rand() * len(pool)))]
    at = lower.find(a.lower())
    wrong = sentence[:at] + b + sentence[at + len(a):]
    return (wrong, b, sentence[at:at + len(a)]) if wrong != sentence else None


def build_lesson(sentences: list[str], terms: list[str], rand=random.random) -> list[dict] | None:
    """Correct sentences with one or two turned into malfunctions (never the first, which sets the
    topic). None when no sentence can be changed."""
    candidates = []
    for index, text in enumerate(sentences):
        if index == 0:
            continue
        made = corrupt(text, terms, rand)
        if made:
            candidates.append((index, made))
    if not candidates:
        return None
    count = 2 if len(sentences) >= 5 and len(candidates) >= 2 and rand() < 0.5 else 1
    picked = []
    for _ in range(count):
        choice = candidates.pop(min(len(candidates) - 1, int(rand() * len(candidates))))
        picked.append(choice)
    wrong = dict(picked)
    lesson = []
    for index, text in enumerate(sentences):
        if index in wrong:
            changed, said, right = wrong[index]
            lesson.append({"text": changed, "wrong": True, "fix": text, "why": why_text(said, right)})
        else:
            lesson.append({"text": text, "wrong": False, "fix": "", "why": ""})
    return lesson


def corrupt_with_model(sentence: str, note: str, language: str) -> tuple[str, str] | None:
    """When no key word can be swapped: the model changes one fact of a single sentence; kept only if
    it really changed a word (not just the wording around it)."""
    schema = _object(wrong=STRING, why=STRING)
    messages = [
        {"role": "system", "content": "너는 시험 문제 출제자다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"노트 내용:\n{note[:1500]}\n\n바른 문장: {sentence}\n\n"
            "이 문장에서 핵심 단어나 숫자 하나만 바꿔서, 학습자가 헷갈릴 만한 틀린 문장을 만들어라. "
            "말투와 나머지 단어는 그대로 둬라. 뜻이 실제로 틀려야 한다(같은 뜻으로 바꿔 말하기는 안 된다). "
            "wrong: 틀린 문장, why: 무엇이 왜 틀렸는지 한국어 한 문장.\n"
            '형식: {"wrong": "...", "why": "..."}'
        )},
    ]
    try:
        data = _json_reply(messages, "오작동 문장 형식 오류", STRUCTURED, schema)
    except AIServiceError:
        return None
    wrong, why = _sentence(data.get("wrong") if isinstance(data, dict) else ""), _sentence(data.get("why") if isinstance(data, dict) else "")
    words = lambda t: set(re.findall(r"[\w]+", t.lower()))
    if not wrong or wrong == sentence or not (words(wrong) - words(sentence)) or len(wrong) > len(sentence) * 1.6:
        return None
    return wrong, why or "노트 내용과 달라요."


def write_lesson(record: dict, mixups: list[str]) -> list[dict]:
    language = record["language"]
    lang_rule = "" if language == DEFAULT_LANGUAGE else f" 문장은 {language_name(language)}로 써라."
    schema = _array_of(STRING, "sentences")
    messages = [
        {"role": "system", "content": "너는 우주선의 훈련 로봇이다. 학습자의 노트를 학습해서 다시 설명한다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"과목: {record['planet']} / 주제: {record['moon']}\n노트 제목: {record['title']}\n노트 내용:\n{record['text'] or record['title']}\n\n"
            f"이 노트 내용을 {MIN_SENTENCES + 1}~{MAX_SENTENCES - 1}개의 짧은 문장으로 차례대로, 노트에 맞게 정확히 설명하라. "
            "노트의 핵심 용어를 그대로 쓰고, 노트에 없는 사실은 지어내지 마라. 첫 문장은 무엇에 대한 설명인지 말한다."
            f"{lang_rule}\n"
            '형식: {"sentences": ["...", "..."]}'
        )},
    ]
    terms = list(record.get("terms") or [])
    for pair in mixups:
        for name in re.split(r"\s*↔\s*", pair) if "↔" in pair else []:
            if name and name not in terms:
                terms.append(name)
    for _ in range(2):
        try:
            sentences = clean_sentences(_json_reply(messages, "훈련 로봇 출력 형식 오류", STRUCTURED, schema))
        except AIServiceError:
            sentences = None
        if not sentences:
            continue
        lesson = build_lesson(sentences, terms)
        if lesson:
            return lesson
        # No key word to swap: let the model change one fact of one sentence.
        for index in sorted(range(1, len(sentences)), key=lambda i: -len(sentences[i])):
            made = corrupt_with_model(sentences[index], record["text"], language)
            if made:
                return [{"text": made[0], "wrong": True, "fix": t, "why": made[1]} if i == index
                        else {"text": t, "wrong": False, "fix": "", "why": ""} for i, t in enumerate(sentences)]
    raise AIServiceError("훈련 로봇이 출력을 준비하지 못했어요. 잠시 뒤 다시 시도해 주세요.")


def start(profile_id: str, record_id: str | None, moon_id: str | None) -> dict | None:
    if not record_id and moon_id:
        record_id = pick_record(profile_id, moon_id)
    record = load_record(profile_id, record_id) if record_id else None
    if not record:
        return None
    sentences = write_lesson(record, confusions(profile_id, record["id"]))
    lesson_id = _keep({"profileId": profile_id, "record": record, "sentences": sentences})
    return {
        "lessonId": lesson_id, "recordId": record["id"], "title": record["title"], "moonId": record["moonId"],
        "moon": record["moon"], "planetId": record["planetId"], "language": record["language"],
        "sentences": [s["text"] for s in sentences], "errors": sum(s["wrong"] for s in sentences),
    }


def judge_fixes(record: dict, pairs: list[dict]) -> list[dict]:
    """Whether each of the learner's fixes says what the right sentence says: good / partly / no."""
    if not pairs:
        return []
    schema = _array_of(_object(verdict=STRING, comment=STRING), "results")
    listing = "\n".join(f"{i + 1}. 틀린 문장: {p['text']}\n   바른 문장: {p['fix']}\n   학습자가 고친 것: {p['given'] or '(비어 있음)'}"
                        for i, p in enumerate(pairs))
    messages = [
        {"role": "system", "content": "너는 우주선의 정비 감독관이다. 학습자가 훈련 로봇의 틀린 문장을 제대로 고쳤는지 본다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"노트 제목: {record['title']}\n{listing}\n\n"
            "각 항목마다 verdict(good: 핵심을 바르게 고침, partly: 방향은 맞지만 빠지거나 흐림, no: 틀렸거나 비어 있음)와 "
            "comment(한국어 한 문장, 무엇이 맞고 무엇이 빠졌는지)를 순서대로 써라. 표현이 달라도 뜻이 맞으면 good이다.\n"
            '형식: {"results": [{"verdict": "good", "comment": "..."}]}'
        )},
    ]
    try:
        data = _json_reply(messages, "교정 판정 형식 오류", STRUCTURED, schema)
    except AIServiceError:
        data = None
    results = data.get("results") if isinstance(data, dict) else data
    out = []
    for i, pair in enumerate(pairs):
        item = results[i] if isinstance(results, list) and i < len(results) and isinstance(results[i], dict) else {}
        verdict = item.get("verdict") if item.get("verdict") in ("good", "partly", "no") else None
        if not pair["given"].strip():
            verdict = "no"
        out.append({"verdict": verdict or "unknown", "comment": _sentence(item.get("comment")) or ("고친 문장을 적지 않았어요." if not pair["given"].strip() else "")})
    return out


def score(sentences: list[dict], marks: dict[int, str], verdicts: dict[int, str]) -> dict:
    """Caught / missed / false alarms, and whether the lesson counts as passed: every wrong
    sentence caught, no more than one right sentence accused, and the fixes at least partly right."""
    wrong = [i for i, s in enumerate(sentences) if s["wrong"]]
    caught = [i for i in wrong if i in marks]
    false_alarms = [i for i in marks if 0 <= i < len(sentences) and not sentences[i]["wrong"]]
    fixed = [i for i in caught if verdicts.get(i) in ("good", "partly", "unknown")]
    passed = len(caught) == len(wrong) and len(false_alarms) <= 1 and len(fixed) == len(caught)
    points = len(caught) * 2 + sum(1 for i in caught if verdicts.get(i) == "good") - len(false_alarms)
    return {"caught": len(caught), "errors": len(wrong), "falseAlarms": len(false_alarms), "passed": passed, "points": max(0, points)}


def grade(profile_id: str, lesson_id: str, marks: list[dict]) -> dict | None:
    lesson = _lesson(profile_id, lesson_id)
    if not lesson:
        return None
    sentences = lesson["sentences"]
    marked = {int(m["index"]): str(m.get("fix") or "")[:400] for m in marks if 0 <= int(m["index"]) < len(sentences)}
    caught = [i for i in sorted(marked) if sentences[i]["wrong"]]
    judged = judge_fixes(lesson["record"], [{"text": sentences[i]["text"], "fix": sentences[i]["fix"], "given": marked[i]} for i in caught])
    verdicts = {i: j["verdict"] for i, j in zip(caught, judged)}
    comments = {i: j["comment"] for i, j in zip(caught, judged)}
    result = score(sentences, marked, verdicts)
    with _lock:
        _lessons.pop(lesson_id, None)
    # The robot's points live on the profile (medals, backups).
    try:
        saved = achievement_service.count(profile_id, "crewPoints", result["points"])
        total = saved["crewPoints"] if saved else None
    except Exception:
        total = None
    return {
        **result,
        "crewPoints": total,
        "recordId": lesson["record"]["id"],
        "sentences": [{
            "text": s["text"], "wrong": s["wrong"], "fix": s["fix"], "why": s["why"],
            "marked": i in marked, "given": marked.get(i, ""), "verdict": verdicts.get(i), "comment": comments.get(i, ""),
        } for i, s in enumerate(sentences)],
    }
