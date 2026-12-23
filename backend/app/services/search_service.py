"""Search across a profile's records and terms, and links between related records.

Keyword search uses Neo4j full-text indexes. Meaning search and related records use
embeddings from LM Studio when an embedding model is available; vectors live on
RecordEmbedding nodes keyed by record id and are refreshed whenever a record's text changes.
A personal library is small enough to compare vectors in Python, so no vector index is needed.
"""
import hashlib
import logging
import math
import re
import time

import requests

from app.core.config import settings
from app.db.neo4j_client import neo4j_client
from app.services.ai_service import _plain_text

logger = logging.getLogger(__name__)

OWNED_RECORD_PATH = "(:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_MOON]->(m:Moon)-[:HAS_RECORD]->(r)"
RECORD_FIELDS = ("r.id AS id, r.title AS title, r.summary AS summary, r.content AS content, "
                 "r.sourceType AS sourceType, m.id AS moonId, m.name AS moonName, p.id AS planetId, p.name AS planetName")
LUCENE_SPECIAL = re.compile(r'([+\-&|!(){}\[\]^"~*?:\\/])')
EMBED_TEXT_CHARS = 1500
EMBED_BATCH = 16
# Cosine similarity below this is not shown as related / as a meaning match. Tuned on bge-m3 with
# Korean notes: same-topic pairs scored 0.47-0.64, unrelated ones up to 0.46 (2026-12-08).
RELATED_MIN = 0.47
MEANING_MIN = 0.5


# Embedding models known to handle Korean. English-only models (nomic-embed, all-MiniLM, e5-v2...)
# score unrelated Korean notes as similar, so they are not picked automatically.
MULTILINGUAL_HINTS = ("multilingual", "bge-m3", "kure", "korean", "ko-sroberta", "jina-embeddings-v3",
                      "qwen3-embedding", "arctic-embed-l-v2", "labse")


def is_multilingual(model_id: str) -> bool:
    name = model_id.lower()
    return any(hint in name for hint in MULTILINGUAL_HINTS)


def lucene_query(text: str, max_words: int = 12) -> str:
    """User text as a safe full-text query; latin words also match as prefixes (e.g. "overf")."""
    parts = []
    for token in text.split()[:max_words]:
        escaped = LUCENE_SPECIAL.sub(r"\\\1", token.lower())
        if not escaped:
            continue
        parts.append(escaped)
        if re.fullmatch(r"[a-z0-9]{2,}", escaped):
            parts.append(f"{escaped}*")
    return " ".join(parts)


def snippet(text: str, query: str, width: int = 120) -> str:
    """A short passage around the first place the query (or part of it) appears."""
    plain = _plain_text(text)
    lowered = plain.lower()
    at = -1
    for token in sorted(query.lower().split(), key=len, reverse=True):
        # Korean words often carry particles, so also try the first two characters.
        needles = (token,) if token.isascii() else (token, token[:2])
        for needle in needles:
            if (at := lowered.find(needle)) != -1:
                break
        if at != -1:
            break
    start = max(0, at - width // 3) if at != -1 else 0
    piece = plain[start:start + width]
    return ("…" if start > 0 else "") + piece + ("…" if start + width < len(plain) else "")


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    norm = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
    return dot / norm if norm else 0.0


class Embedder:
    """Finds an embedding model in LM Studio and turns text into vectors."""

    def __init__(self):
        self._model: str | None = None
        self._skipped: list[str] = []
        self._checked_at: float | None = None

    @property
    def base_url(self) -> str:
        return settings.LM_STUDIO_URL.split("/chat/completions")[0].rstrip("/")

    def model(self) -> str | None:
        # Re-check every minute so loading a model in LM Studio turns meaning search on without a restart.
        # (Never checked yet: check now, even if the computer started less than a minute ago.)
        if self._checked_at is not None and time.monotonic() - self._checked_at < 60:
            return self._model
        self._checked_at = time.monotonic()
        try:
            response = requests.get(f"{self.base_url}/models", timeout=3)
            response.raise_for_status()
            ids = [item["id"] for item in response.json().get("data", [])]
        except (requests.RequestException, ValueError, KeyError, TypeError):
            self._model = None
            return None
        embedding_ids = [i for i in ids if "embed" in i.lower() or is_multilingual(i)]
        if settings.LM_EMBEDDING_MODEL and settings.LM_EMBEDDING_MODEL in ids:
            self._model = settings.LM_EMBEDDING_MODEL
        else:
            self._model = next((i for i in embedding_ids if is_multilingual(i)), None)
        self._skipped = [i for i in embedding_ids if i != self._model and not is_multilingual(i)]
        return self._model

    def status(self) -> dict:
        model = self.model()
        return {"model": model, "skipped": list(self._skipped)}

    @staticmethod
    def _prefix(model: str, kind: str) -> str:
        # Some embedding models expect a task prefix on every input.
        name = model.lower()
        if "nomic" in name:
            return "search_query: " if kind == "query" else "search_document: "
        if "e5" in name:
            return "query: " if kind == "query" else "passage: "
        return ""

    def embed(self, texts: list[str], kind: str = "document") -> list[list[float]] | None:
        model = self.model()
        if not model or not texts:
            return None
        prefix = self._prefix(model, kind)
        try:
            response = requests.post(f"{self.base_url}/embeddings",
                                     json={"model": model, "input": [prefix + t for t in texts]}, timeout=60)
            response.raise_for_status()
            data = sorted(response.json()["data"], key=lambda item: item["index"])
            return [item["embedding"] for item in data]
        except (requests.RequestException, ValueError, KeyError, TypeError):
            logger.warning("Embedding request failed; falling back to keyword search", exc_info=True)
            self._checked_at = None  # ask again next time
            return None


def record_text(row: dict) -> str:
    parts = [row.get("title") or "", row.get("summary") or "", _plain_text(row.get("content") or "")]
    return " \n".join(p for p in parts if p)[:EMBED_TEXT_CHARS]


class SearchService:
    def __init__(self, embedder: Embedder | None = None):
        self.embedder = embedder or Embedder()

    # ---------- keyword ----------
    def keyword_records(self, profile_id: str, query: str, limit: int = 20, exclude: str | None = None,
                        max_words: int = 12) -> list[dict]:
        q = lucene_query(query, max_words)
        if not q:
            return []
        cypher = (
            "CALL db.index.fulltext.queryNodes('record_text', $q, {limit: 300}) YIELD node AS r, score "
            f"MATCH {OWNED_RECORD_PATH} WHERE r.id <> coalesce($exclude, '') "
            f"RETURN {RECORD_FIELDS}, score ORDER BY score DESC LIMIT $limit"
        )
        with neo4j_client.get_session() as session:
            rows = session.run(cypher, q=q, profileId=profile_id, limit=limit, exclude=exclude)
            return [dict(row) for row in rows]

    def keyword_terms(self, profile_id: str, query: str, limit: int = 10) -> list[dict]:
        q = lucene_query(query)
        if not q:
            return []
        cypher = (
            "CALL db.index.fulltext.queryNodes('term_text', $q, {limit: 200}) YIELD node AS t, score "
            "MATCH (:Profile {id: $profileId})-[:OWNS]->(p:Planet)-[:HAS_TERM]->(t) "
            "RETURN t.id AS id, t.term AS term, t.definition AS definition, t.example AS example, "
            "t.moonId AS moonId, t.sourceRecordId AS sourceRecordId, p.id AS planetId, p.name AS planetName, score "
            "ORDER BY score DESC LIMIT $limit"
        )
        with neo4j_client.get_session() as session:
            return [dict(row) for row in session.run(cypher, q=q, profileId=profile_id, limit=limit)]

    # ---------- embeddings ----------
    def _profile_records(self, profile_id: str) -> list[dict]:
        cypher = (f"MATCH {OWNED_RECORD_PATH} WITH r, m, p "
                  "OPTIONAL MATCH (e:RecordEmbedding {recordId: r.id}) "
                  f"RETURN {RECORD_FIELDS}, e.key AS embeddingKey, e.vector AS vector")
        with neo4j_client.get_session() as session:
            return [dict(row) for row in session.run(cypher, profileId=profile_id)]

    def embedded_records(self, profile_id: str) -> list[dict] | None:
        """Every record of the profile with an up-to-date vector, or None without an embedding model."""
        model = self.embedder.model()
        if not model:
            return None
        rows = self._profile_records(profile_id)
        stale = []
        for row in rows:
            text = record_text(row)
            row["key"] = hashlib.sha1(f"{model}\n{text}".encode("utf-8")).hexdigest()
            if row.get("embeddingKey") != row["key"] or not row.get("vector"):
                stale.append((row, text))
        for start in range(0, len(stale), EMBED_BATCH):
            batch = stale[start:start + EMBED_BATCH]
            vectors = self.embedder.embed([text for _, text in batch])
            if vectors is None:
                return None
            updates = []
            for (row, _), vector in zip(batch, vectors):
                row["vector"] = vector
                updates.append({"recordId": row["id"], "key": row["key"], "vector": vector})
            with neo4j_client.get_session() as session:
                session.run("UNWIND $rows AS row MERGE (e:RecordEmbedding {recordId: row.recordId}) "
                            "SET e.key = row.key, e.vector = row.vector", rows=updates).consume()
        if stale:
            self.drop_orphan_embeddings()
        return rows

    @staticmethod
    def drop_orphan_embeddings():
        with neo4j_client.get_session() as session:
            session.run("MATCH (e:RecordEmbedding) WHERE NOT EXISTS { MATCH (:KnowledgeRecord {id: e.recordId}) } "
                        "DELETE e").consume()

    # ---------- public ----------
    @staticmethod
    def _public(row: dict, query: str = "", **extra) -> dict:
        return {
            "id": row["id"], "title": row.get("title") or "", "sourceType": row.get("sourceType") or "Blank",
            "moonId": row["moonId"], "moonName": row.get("moonName") or "",
            "planetId": row["planetId"], "planetName": row.get("planetName") or "",
            "snippet": snippet(row.get("content") or row.get("summary") or "", query),
            **extra,
        }

    def search(self, profile_id: str, query: str, limit: int = 20, min_similarity: float | None = None) -> dict:
        floor = MEANING_MIN if min_similarity is None else min_similarity
        query = query.strip()
        records = [self._public(row, query, match="keyword", score=round(row["score"], 3))
                   for row in self.keyword_records(profile_id, query, limit)]
        semantic = False
        if len(query) >= 2:
            rows = self.embedded_records(profile_id)
            query_vector = (self.embedder.embed([query], kind="query") or [None])[0] if rows is not None else None
            if query_vector is not None:
                semantic = True
                found = {r["id"] for r in records}
                scored = sorted(((cosine(query_vector, row["vector"]), row) for row in rows if row["id"] not in found),
                                key=lambda pair: pair[0], reverse=True)
                for similarity, row in scored[:max(0, limit - len(records))]:
                    if similarity < floor:
                        break
                    records.append(self._public(row, query, match="meaning", score=round(similarity, 3)))
        terms = [{k: v for k, v in row.items() if k != "score"} for row in self.keyword_terms(profile_id, query)]
        return {"query": query, "records": records, "terms": terms, "semantic": semantic}

    def status(self) -> dict:
        return self.embedder.status()

    def related(self, profile_id: str, record_id: str, limit: int = 5, min_similarity: float | None = None) -> dict | None:
        floor = RELATED_MIN if min_similarity is None else min_similarity
        rows = self.embedded_records(profile_id)
        if rows is not None:
            target = next((row for row in rows if row["id"] == record_id), None)
            if target is None:
                return None
            scored = sorted(((cosine(target["vector"], row["vector"]), row) for row in rows if row["id"] != record_id),
                            key=lambda pair: pair[0], reverse=True)
            items = [self._public(row, similarity=round(sim, 3)) for sim, row in scored[:limit] if sim >= floor]
            return {"mode": "meaning", "items": items}

        # Without an embedding model: the records that share the most words with this one's title and opening.
        with neo4j_client.get_session() as session:
            target = session.run(f"MATCH {OWNED_RECORD_PATH} WHERE r.id = $recordId RETURN {RECORD_FIELDS}",
                                 profileId=profile_id, recordId=record_id).single()
        if target is None:
            return None
        words = f"{target['title'] or ''} {target['summary'] or ''} {_plain_text(target['content'] or '')[:400]}"
        items = [self._public(row, score=round(row["score"], 3))
                 for row in self.keyword_records(profile_id, words, limit, exclude=record_id, max_words=40)]
        return {"mode": "keyword", "items": items}


search_service = SearchService()
