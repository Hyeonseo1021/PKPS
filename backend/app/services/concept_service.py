"""The concept map (a small ontology of what is being learnt).

A Concept is one idea ("과적합", "L2 정규화"), kept per profile so that it can join subjects.
Notes and glossary cards point to the concepts they are about (ABOUT), and concepts are linked
by a few kinds of named relation (CONCEPT_LINK {kind}):

  prerequisite  A must be understood before B   (A)-[prerequisite]->(B)
  is_a          A is a kind of B
  part_of       A is a part of B
  contrasts     A and B are easily mixed up / opposites (stored once, read both ways)
  related       A and B are closely connected otherwise

The AI only proposes concepts and relations for a note; nothing is saved until the person
confirms. The same idea under another name or language is one concept with aliases.
"""
import re
import uuid
from datetime import datetime, timezone

from app.core.languages import DEFAULT_LANGUAGE, language_name, normalize_language
from app.db.neo4j_client import neo4j_client
from app.services.ai_service import AIFormatError, STRING, STRINGS, STRUCTURED, _json_reply, _object, _plain_text, _retry_format

KINDS = ("prerequisite", "is_a", "part_of", "contrasts", "related")
KIND_LABEL = {"prerequisite": "먼저 알아야 함", "is_a": "~의 한 종류", "part_of": "~의 일부", "contrasts": "헷갈리기 쉬움", "related": "관련"}
MAX_CONCEPTS = 6
MAX_RELATIONS = 10
MAX_EXISTING = 200

OWNED_RECORD = ("(:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(src:KnowledgeRecord {id: $sourceId})")
OWNED_TERM = "(:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_TERM]->(src:Term {id: $sourceId})"
CONCEPTS = "(:Profile {id: $profileId})-[:HAS_CONCEPT]->(c:Concept)"


def concept_key(name: str) -> str:
    """Name for matching: case, spaces and punctuation don't matter ("L2 정규화" = "l2정규화")."""
    return re.sub(r"[\s\-_·.,/()\[\]'\"`]+", "", (name or "").lower())


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clean_name(value) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:80]


# ---------- proposals ----------
def existing_names(session, profile_id: str, planet_id: str | None) -> list[str]:
    """Concept names the model should reuse, this subject's first."""
    rows = session.run(
        f"MATCH {CONCEPTS} "
        "OPTIONAL MATCH (c)<-[:ABOUT]-(:KnowledgeRecord)<-[:HAS_RECORD]-(:Moon)<-[:HAS_MOON]-(mine:Planet {id: $planetId}) "
        "WITH c, count(mine) AS here RETURN c.name AS name ORDER BY here DESC, c.name LIMIT $limit",
        profileId=profile_id, planetId=planet_id or "", limit=MAX_EXISTING)
    return [row["name"] for row in rows]


def clean_proposal(data, existing: list[str]) -> dict:
    """The model's concepts and relations, made safe: names trimmed and deduplicated, each
    marked when it is already a concept, relations only between known names and of known kinds."""
    known = {concept_key(n): n for n in existing}
    concepts, seen = [], set()
    names = dict(known)  # any name or alias the model used -> the name it will be saved under
    for c in (data.get("concepts") if isinstance(data, dict) else None) or []:
        if not isinstance(c, dict):
            continue
        name = _clean_name(c.get("name"))
        if not concept_key(name):
            continue
        given = [name, *(_clean_name(a) for a in (c.get("aliases") or []) if isinstance(a, str))]
        match = next((known[concept_key(g)] for g in given if concept_key(g) in known), None)
        canonical = match or name
        key = concept_key(canonical)
        if key in seen:
            continue
        seen.add(key)
        aliases = [a for a in dict.fromkeys(given) if concept_key(a) and concept_key(a) != key]
        aliases = list({concept_key(a): a for a in aliases}.values())[:4]
        for g in given:
            names.setdefault(concept_key(g), canonical)
        concepts.append({"name": canonical, "aliases": aliases, "description": str(c.get("description") or "").strip()[:200],
                         "existing": match is not None})
        if len(concepts) == MAX_CONCEPTS:
            break
    relations, pairs = [], set()
    for r in (data.get("relations") if isinstance(data, dict) else None) or []:
        if not isinstance(r, dict) or r.get("kind") not in KINDS:
            continue
        a, b = names.get(concept_key(str(r.get("from") or ""))), names.get(concept_key(str(r.get("to") or "")))
        if not a or not b or a == b:
            continue
        pair = (a, b, r["kind"]) if r["kind"] != "contrasts" else (*sorted((a, b)), "contrasts")
        if pair in pairs:
            continue
        pairs.add(pair)
        relations.append({"from": a, "to": b, "kind": r["kind"]})
        if len(relations) == MAX_RELATIONS:
            break
    return {"concepts": concepts, "relations": relations}


def propose(profile_id: str, source: str, source_id: str) -> dict | None:
    """Concept and relation candidates for one note (source="record") or glossary card ("term")."""
    query = (f"MATCH {OWNED_RECORD if source == 'record' else OWNED_TERM} "
             + ("RETURN src.title AS title, coalesce(src.content, src.summary, '') AS text, p.id AS planetId, p.name AS planet, p.language AS language"
                if source == "record" else
                "RETURN src.term AS title, src.definition + ' ' + coalesce(src.example, '') AS text, p.id AS planetId, p.name AS planet, p.language AS language"))
    with neo4j_client.get_session() as session:
        row = session.run(query, profileId=profile_id, sourceId=source_id).single()
        if not row:
            return None
        existing = existing_names(session, profile_id, row["planetId"])
    language = normalize_language(row["language"])
    lang_rule = "" if language == DEFAULT_LANGUAGE else (
        f" 이 과목은 {language_name(language)} 학습이므로 개념 이름은 {language_name(language)} 표현 그대로 쓰고, 한국어 뜻을 aliases에 넣어라.")
    messages = [
        {"role": "system", "content": "너는 학습 노트에서 개념 지도를 만드는 도우미다. 오직 JSON으로만 답한다."},
        {"role": "user", "content": (
            f"과목: {row['planet']}\n노트 제목: {row['title']}\n노트 내용:\n{_plain_text(row['text'])[:6000]}\n\n"
            f"이미 개념 지도에 있는 개념(같은 뜻이면 이 이름을 그대로 써라): {', '.join(existing[:120]) or '없음'}\n\n"
            f"이 노트의 핵심 개념을 최대 {MAX_CONCEPTS}개 뽑아라. 너무 넓은 것(과목 이름 자체)이나 사소한 단어는 빼라. "
            "name은 짧은 개념 이름, aliases는 다른 이름·영어 이름·약어(없으면 빈 배열), description은 한 문장 뜻풀이.\n"
            "그리고 개념 사이 관계를 노트 내용에 근거가 있는 것만 뽑아라. 기존 개념과의 관계도 된다. kind는 다음 중 하나:\n"
            "prerequisite(from을 알아야 to를 이해함), is_a(from은 to의 한 종류), part_of(from은 to의 일부), "
            f"contrasts(서로 헷갈리기 쉽거나 반대), related(그 밖에 밀접함).{lang_rule}\n"
            '형식: {"concepts": [{"name": "...", "aliases": ["..."], "description": "..."}], '
            '"relations": [{"from": "...", "to": "...", "kind": "prerequisite"}]}'
        )},
    ]
    schema = _object(
        concepts={"type": "array", "items": _object(name=STRING, aliases=STRINGS, description=STRING)},
        relations={"type": "array", "items": _object(**{"from": STRING, "to": STRING, "kind": {"type": "string", "enum": list(KINDS)}})},
    )
    error = "AI가 개념을 올바른 형식으로 보내지 않았습니다. 다시 시도해 주세요."

    def attempt():
        cleaned = clean_proposal(_json_reply(messages, error, STRUCTURED, schema), existing)
        if not cleaned["concepts"]:
            raise AIFormatError(error)
        return cleaned
    return {"title": row["title"], **_retry_format(attempt)}


# ---------- saving ----------
FIND = (f"MATCH {CONCEPTS} WHERE c.key = $key OR $key IN coalesce(c.aliasKeys, []) RETURN c.id AS id LIMIT 1")


def _find_or_create(session, profile_id: str, concept: dict) -> str:
    name = _clean_name(concept["name"])
    aliases = [_clean_name(a) for a in concept.get("aliases") or [] if _clean_name(a)]
    for key in [concept_key(name), *map(concept_key, aliases)]:
        row = session.run(FIND, profileId=profile_id, key=key).single()
        if row:
            # Known under another name: keep what is new as aliases.
            names = [name, *aliases]
            session.run("MATCH (c:Concept {id: $id}) "
                        "WITH c, [i IN range(0, size($names) - 1) WHERE $keys[i] <> c.key AND NOT $keys[i] IN coalesce(c.aliasKeys, [])] AS fresh "
                        "SET c.aliases = coalesce(c.aliases, []) + [i IN fresh | $names[i]], "
                        "c.aliasKeys = coalesce(c.aliasKeys, []) + [i IN fresh | $keys[i]]",
                        id=row["id"], names=names, keys=[concept_key(n) for n in names]).consume()
            if concept.get("description"):
                session.run("MATCH (c:Concept {id: $id}) WHERE coalesce(c.description, '') = '' SET c.description = $d",
                            id=row["id"], d=concept["description"][:200]).consume()
            return row["id"]
    concept_id = str(uuid.uuid4())
    session.run("MATCH (pr:Profile {id: $profileId}) CREATE (pr)-[:HAS_CONCEPT]->(c:Concept) SET c = $props",
                profileId=profile_id,
                props={"id": concept_id, "name": name, "key": concept_key(name), "aliases": aliases,
                       "aliasKeys": [concept_key(a) for a in aliases], "description": (concept.get("description") or "")[:200],
                       "createdAt": _now()}).consume()
    return concept_id


def link(session, from_id: str, to_id: str, kind: str) -> None:
    if kind == "contrasts":
        exists = session.run("MATCH (a:Concept {id: $a})-[l:CONCEPT_LINK {kind: 'contrasts'}]-(b:Concept {id: $b}) RETURN count(l) AS n",
                             a=from_id, b=to_id).single()["n"]
        if exists:
            return
    session.run("MATCH (a:Concept {id: $a}), (b:Concept {id: $b}) MERGE (a)-[l:CONCEPT_LINK {kind: $kind}]->(b) "
                "ON CREATE SET l.createdAt = $now", a=from_id, b=to_id, kind=kind, now=_now()).consume()


def apply(profile_id: str, source: str, source_id: str, concepts: list[dict], relations: list[dict]) -> list[dict] | None:
    """Saves the confirmed concepts (reusing ones that exist), links the note or card to them,
    links glossary cards that name them, and adds the confirmed relations."""
    with neo4j_client.get_session() as session:
        owned = session.run(f"MATCH {OWNED_RECORD if source == 'record' else OWNED_TERM} RETURN src.id AS id",
                            profileId=profile_id, sourceId=source_id).single()
        if not owned:
            return None
        ids = {}
        for concept in concepts[:MAX_CONCEPTS * 2]:
            concept_id = _find_or_create(session, profile_id, concept)
            ids[concept_key(concept["name"])] = concept_id
            session.run(f"MATCH {OWNED_RECORD if source == 'record' else OWNED_TERM} MATCH (c:Concept {{id: $cid}}) MERGE (src)-[:ABOUT]->(c)",
                        profileId=profile_id, sourceId=source_id, cid=concept_id).consume()
            # A glossary card with the same name is about the same idea.
            session.run("MATCH (:Profile {id: $profileId})-[:OWNS]->(:Planet)-[:HAS_TERM]->(t:Term), (c:Concept {id: $cid}) "
                        "WHERE replace(toLower(t.term), ' ', '') = c.key OR replace(toLower(t.term), ' ', '') IN coalesce(c.aliasKeys, []) "
                        "MERGE (t)-[:ABOUT]->(c)", profileId=profile_id, cid=concept_id).consume()
        for rel in relations[:MAX_RELATIONS * 2]:
            a = ids.get(concept_key(rel["from"])) or _lookup(session, profile_id, rel["from"])
            b = ids.get(concept_key(rel["to"])) or _lookup(session, profile_id, rel["to"])
            if a and b and a != b and rel["kind"] in KINDS:
                link(session, a, b, rel["kind"])
        return [{"id": cid, "name": next(c["name"] for c in concepts if concept_key(c["name"]) == key)} for key, cid in ids.items()]


def _lookup(session, profile_id: str, name: str) -> str | None:
    row = session.run(FIND, profileId=profile_id, key=concept_key(name)).single()
    return row["id"] if row else None


# ---------- reading ----------
def graph(profile_id: str) -> dict:
    """Every concept with how much is known about it, and every relation, for the concept map."""
    with neo4j_client.get_session() as session:
        concepts = [dict(row) for row in session.run(
            f"MATCH {CONCEPTS} "
            "OPTIONAL MATCH (c)<-[:ABOUT]-(r:KnowledgeRecord)<-[:HAS_RECORD]-(:Moon)<-[:HAS_MOON]-(rp:Planet) "
            "WITH c, collect(DISTINCT r) AS records, collect(DISTINCT rp.id) AS recordPlanets "
            "OPTIONAL MATCH (c)<-[:ABOUT]-(t:Term)<-[:HAS_TERM]-(tp:Planet) "
            "WITH c, records, recordPlanets, count(DISTINCT t) AS terms, collect(DISTINCT tp.id) AS termPlanets "
            "RETURN c.id AS id, c.name AS name, coalesce(c.aliases, []) AS aliases, coalesce(c.description, '') AS description, "
            "size(records) AS records, terms, "
            "CASE WHEN size(records) = 0 THEN null ELSE reduce(s = 0.0, r IN records | s + coalesce(r.understandingLevel, 0)) / size(records) END AS mastery, "
            "[x IN recordPlanets + termPlanets WHERE x IS NOT NULL] AS planetIds",
            profileId=profile_id)]
        links = [dict(row) for row in session.run(
            f"MATCH {CONCEPTS}-[l:CONCEPT_LINK]->(b:Concept) RETURN c.id AS source, b.id AS target, l.kind AS kind",
            profileId=profile_id)]
        # Which notes and cards are about which concept (for weak spots and the map).
        about = [dict(row) for row in session.run(
            f"MATCH {CONCEPTS}<-[:ABOUT]-(x) WHERE x:KnowledgeRecord OR x:Term "
            "RETURN CASE WHEN x:Term THEN 'term' ELSE 'record' END AS kind, x.id AS id, c.id AS concept",
            profileId=profile_id)]
    for c in concepts:
        c["planetIds"] = list(dict.fromkeys(c["planetIds"]))
        c["mastery"] = None if c["mastery"] is None else round(c["mastery"])
    return {"concepts": concepts, "links": links, "about": about}


def detail(profile_id: str, concept_id: str) -> dict | None:
    with neo4j_client.get_session() as session:
        row = session.run(f"MATCH {CONCEPTS} WHERE c.id = $id RETURN c", profileId=profile_id, id=concept_id).single()
        if not row:
            return None
        concept = {k: v for k, v in dict(row["c"]).items() if k not in ("key", "aliasKeys")}
        concept["records"] = [dict(r) for r in session.run(
            "MATCH (c:Concept {id: $id})<-[:ABOUT]-(r:KnowledgeRecord)<-[:HAS_RECORD]-(m:Moon)<-[:HAS_MOON]-(p:Planet) "
            "RETURN r.id AS id, r.title AS title, r.understandingLevel AS understanding, m.id AS moonId, m.name AS moon, p.id AS planetId, p.name AS planet "
            "ORDER BY r.understandingLevel", id=concept_id)]
        concept["terms"] = [dict(r) for r in session.run(
            "MATCH (c:Concept {id: $id})<-[:ABOUT]-(t:Term)<-[:HAS_TERM]-(p:Planet) RETURN t.id AS id, t.term AS term, t.definition AS definition, p.name AS planet",
            id=concept_id)]
        concept["links"] = [dict(r) for r in session.run(
            "MATCH (c:Concept {id: $id})-[l:CONCEPT_LINK]-(o:Concept) "
            "RETURN o.id AS id, o.name AS name, l.kind AS kind, startNode(l) = c AS outgoing", id=concept_id)]
    return concept


def concepts_of(profile_id: str, source: str, source_id: str) -> list[dict]:
    with neo4j_client.get_session() as session:
        return [dict(r) for r in session.run(
            f"MATCH {OWNED_RECORD if source == 'record' else OWNED_TERM}-[:ABOUT]->(c:Concept) RETURN c.id AS id, c.name AS name ORDER BY c.name",
            profileId=profile_id, sourceId=source_id)]


# ---------- editing ----------
def rename(profile_id: str, concept_id: str, name: str) -> bool:
    name = _clean_name(name)
    with neo4j_client.get_session() as session:
        row = session.run(f"MATCH {CONCEPTS} WHERE c.id = $id "
                          "SET c.aliases = [a IN coalesce(c.aliases, []) + [c.name] WHERE a <> $name], "
                          "c.aliasKeys = [k IN coalesce(c.aliasKeys, []) + [c.key] WHERE k <> $key], c.name = $name, c.key = $key RETURN c.id AS id",
                          profileId=profile_id, id=concept_id, name=name, key=concept_key(name)).single()
    return row is not None


def merge(profile_id: str, source_id: str, target_id: str) -> bool:
    """Folds one concept into another: its notes, cards, relations and names move over."""
    if source_id == target_id:
        return False
    with neo4j_client.get_session() as session:
        both = session.run(f"MATCH {CONCEPTS} WHERE c.id IN [$a, $b] RETURN count(c) AS n", profileId=profile_id, a=source_id, b=target_id).single()["n"]
        if both != 2:
            return False
        session.run("MATCH (s:Concept {id: $s})<-[:ABOUT]-(x), (t:Concept {id: $t}) MERGE (x)-[:ABOUT]->(t)", s=source_id, t=target_id).consume()
        for direction in ("out", "in"):
            rows = session.run(
                "MATCH (s:Concept {id: $s})-[l:CONCEPT_LINK]->(o:Concept) WHERE o.id <> $t RETURN o.id AS other, l.kind AS kind" if direction == "out" else
                "MATCH (s:Concept {id: $s})<-[l:CONCEPT_LINK]-(o:Concept) WHERE o.id <> $t RETURN o.id AS other, l.kind AS kind",
                s=source_id, t=target_id)
            for r in list(rows):
                link(session, target_id, r["other"], r["kind"]) if direction == "out" else link(session, r["other"], target_id, r["kind"])
        session.run("MATCH (s:Concept {id: $s}), (t:Concept {id: $t}) "
                    "SET t.aliases = [a IN coalesce(t.aliases, []) + [s.name] + coalesce(s.aliases, []) WHERE a <> t.name], "
                    "t.aliasKeys = [k IN coalesce(t.aliasKeys, []) + [s.key] + coalesce(s.aliasKeys, []) WHERE k <> t.key] "
                    "DETACH DELETE s", s=source_id, t=target_id).consume()
        # Each name once (no APOC here).
        session.run("MATCH (t:Concept {id: $t}) WITH t, reduce(o = [], a IN t.aliases | CASE WHEN a IN o THEN o ELSE o + a END) AS a1, "
                    "reduce(o = [], k IN t.aliasKeys | CASE WHEN k IN o THEN o ELSE o + k END) AS k1 SET t.aliases = a1, t.aliasKeys = k1",
                    t=target_id).consume()
    return True


def delete(profile_id: str, concept_id: str) -> bool:
    with neo4j_client.get_session() as session:
        return session.run(f"MATCH {CONCEPTS} WHERE c.id = $id DETACH DELETE c RETURN count(c) AS n",
                           profileId=profile_id, id=concept_id).single()["n"] > 0


def unlink_source(profile_id: str, source: str, source_id: str, concept_id: str) -> bool:
    with neo4j_client.get_session() as session:
        return session.run(f"MATCH {OWNED_RECORD if source == 'record' else OWNED_TERM}-[a:ABOUT]->(c:Concept {{id: $cid}}) DELETE a RETURN count(a) AS n",
                           profileId=profile_id, sourceId=source_id, cid=concept_id).single()["n"] > 0


def delete_link(profile_id: str, from_id: str, to_id: str, kind: str) -> bool:
    with neo4j_client.get_session() as session:
        return session.run(f"MATCH {CONCEPTS}-[l:CONCEPT_LINK {{kind: $kind}}]-(b:Concept {{id: $to}}) WHERE c.id = $from "
                           "DELETE l RETURN count(l) AS n", profileId=profile_id, **{"from": from_id}, to=to_id, kind=kind).single()["n"] > 0


def add_link(profile_id: str, from_id: str, to_id: str, kind: str) -> bool:
    if kind not in KINDS or from_id == to_id:
        return False
    with neo4j_client.get_session() as session:
        n = session.run(f"MATCH {CONCEPTS} WHERE c.id IN [$a, $b] RETURN count(c) AS n", profileId=profile_id, a=from_id, b=to_id).single()["n"]
        if n != 2:
            return False
        link(session, from_id, to_id, kind)
    return True


def remove_orphans(profile_id: str) -> int:
    """Concepts no note or card is about any more (their notes were deleted) go too."""
    with neo4j_client.get_session() as session:
        return session.run(f"MATCH {CONCEPTS} WHERE NOT EXISTS {{ (c)<-[:ABOUT]-() }} DETACH DELETE c RETURN count(c) AS n",
                           profileId=profile_id).single()["n"]


# ---------- uses in learning ----------


def relations_of_record(profile_id: str, record_id: str) -> list[dict]:
    """Relations between this note's concepts and others, worth asking about ("how do A and B differ?")."""
    with neo4j_client.get_session() as session:
        return [dict(r) for r in session.run(
            f"MATCH {OWNED_RECORD}-[:ABOUT]->(c:Concept)-[l:CONCEPT_LINK]-(o:Concept) "
            "RETURN DISTINCT startNode(l).name AS from, endNode(l).name AS to, l.kind AS kind",
            profileId=profile_id, sourceId=record_id)]


def relation_prompt(relation: dict) -> str:
    """A relation in words, for a question about it."""
    a, b, kind = relation["from"], relation["to"], relation["kind"]
    return {
        "prerequisite": f"'{a}'를 알아야 '{b}'를 이해할 수 있다",
        "is_a": f"'{a}'는 '{b}'의 한 종류다",
        "part_of": f"'{a}'는 '{b}'의 일부다",
        "contrasts": f"'{a}'와 '{b}'는 헷갈리기 쉽다",
        "related": f"'{a}'와 '{b}'는 밀접하게 관련 있다",
    }.get(kind, f"'{a}'와 '{b}'는 관련 있다")


def weak_prerequisites(profile_id: str, kind: str, source_id: str, below: int = 60) -> list[dict]:
    """Concepts that must come before what this note or card is about, and are themselves weak."""
    with neo4j_client.get_session() as session:
        return [dict(r) for r in session.run(
            f"MATCH {OWNED_RECORD if kind == 'record' else OWNED_TERM}-[:ABOUT]->(:Concept)<-[:CONCEPT_LINK {{kind: 'prerequisite'}}]-(pre:Concept) "
            "WITH DISTINCT pre OPTIONAL MATCH (pre)<-[:ABOUT]-(mr:KnowledgeRecord) "
            "WITH pre, avg(mr.understandingLevel) AS mastery WHERE mastery IS NOT NULL AND mastery < $below "
            "RETURN pre.name AS name, round(mastery) AS mastery ORDER BY mastery LIMIT 3",
            profileId=profile_id, sourceId=source_id, below=below)]


def planet_gaps(profile_id: str, planet_id: str, limit: int = 8) -> list[str]:
    """Concepts the map says belong with this subject (linked to its concepts) that none of its notes covers."""
    with neo4j_client.get_session() as session:
        return [r["name"] for r in session.run(
            "MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet {id: $planetId})-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(:KnowledgeRecord)-[:ABOUT]->(c:Concept) "
            "WITH p, collect(DISTINCT c) AS mine "
            "UNWIND mine AS c MATCH (c)-[:CONCEPT_LINK]-(o:Concept) WHERE NOT o IN mine "
            "AND NOT EXISTS { (o)<-[:ABOUT]-(:KnowledgeRecord)<-[:HAS_RECORD]-(:Moon)<-[:HAS_MOON]-(p) } "
            "RETURN DISTINCT o.name AS name LIMIT $limit",
            profileId=profile_id, planetId=planet_id, limit=limit)]
