"""What the medals count, kept on the profile (so it is in backups and survives a new computer):
training-robot points, focus voyages, repair calls, planet alignments, the confidence gauge's running
totals and the day each medal was earned.

Profile properties: crewPoints, voyages, repairs, alignments (whole numbers), confidenceJson
({"sure": {"n", "correct"}, "maybe": …, "guess": …}) and badgesJson ({medal id: ISO date}).

Docking (removed 12/24) was replaced by repair calls: an old `dockings` count is read as repairs
and folded into `repairs` on the next write, and the 'docking-1' medal reads as 'repair-1'.
"""
import json

from app.db.neo4j_client import neo4j_client

COUNTERS = ("crewPoints", "voyages", "repairs", "alignments")
RENAMED_BADGES = {"docking-1": "repair-1"}
LEVELS = ("sure", "maybe", "guess")
PROFILE = "MATCH (p:Profile {id: $profileId})"


def empty_totals() -> dict:
    return {level: {"n": 0, "correct": 0} for level in LEVELS}


def _totals(raw) -> dict:
    out = empty_totals()
    try:
        data = json.loads(raw) if isinstance(raw, str) else (raw or {})
    except ValueError:
        data = {}
    for level in LEVELS:
        item = data.get(level) if isinstance(data, dict) else None
        if isinstance(item, dict):
            n = max(0, int(item.get("n") or 0))
            out[level] = {"n": n, "correct": max(0, min(n, int(item.get("correct") or 0)))}
    return out


def _badges(raw) -> dict:
    try:
        data = json.loads(raw) if isinstance(raw, str) else (raw or {})
    except ValueError:
        return {}
    if not isinstance(data, dict):
        return {}
    out: dict = {}
    for key, when in data.items():
        if isinstance(when, str):
            key = RENAMED_BADGES.get(str(key), str(key))[:40]
            out[key] = min(out.get(key, when[:40]), when[:40])
    return out


def add_totals(base: dict, more: dict) -> dict:
    more = _totals(more)
    return {level: {"n": base[level]["n"] + more[level]["n"], "correct": base[level]["correct"] + more[level]["correct"]} for level in LEVELS}


def merge_badges(saved: dict, earned: dict) -> dict:
    """Earned medals added; a medal already saved keeps its first date."""
    out = dict(saved)
    for key, when in _badges(earned).items():
        if key not in out or when < out[key]:
            out[key] = when
    return out


def view(props: dict) -> dict:
    return {
        **{key: int(props.get(key) or 0) + (int(props.get("dockings") or 0) if key == "repairs" else 0) for key in COUNTERS},
        "confidence": _totals(props.get("confidenceJson")),
        "badges": _badges(props.get("badgesJson")),
    }


def get(profile_id: str) -> dict | None:
    with neo4j_client.get_session() as session:
        row = session.run(f"{PROFILE} RETURN properties(p) AS props", profileId=profile_id).single()
    return view(row["props"]) if row else None


def count(profile_id: str, key: str, by: int = 1) -> dict | None:
    if key not in COUNTERS:
        raise ValueError(key)
    # repairs also takes in an old dockings count (and drops it), so nothing is counted twice.
    old = " + coalesce(p.dockings, 0)" if key == "repairs" else ""
    tidy = " REMOVE p.dockings" if key == "repairs" else ""
    with neo4j_client.get_session() as session:
        row = session.run(f"{PROFILE} SET p.{key} = coalesce(p.{key}, 0){old} + $by{tidy} RETURN properties(p) AS props",
                          profileId=profile_id, by=max(0, int(by))).single()
    return view(row["props"]) if row else None


def _update(profile_id: str, change) -> dict | None:
    """Read, change and write the JSON fields in one transaction."""
    def work(tx):
        row = tx.run(f"{PROFILE} RETURN properties(p) AS props", profileId=profile_id).single()
        if not row:
            return None
        props = dict(row["props"])
        now = view(props)
        # Every write settles an old dockings count into repairs.
        updates = {"repairs": now["repairs"], "dockings": None, **change(now)}
        tx.run(f"{PROFILE} SET p += $updates", profileId=profile_id, updates=updates).consume()
        props.update(updates)
        props.pop("dockings", None)
        return view(props)
    with neo4j_client.get_session() as session:
        return session.execute_write(work)


def add_confidence(profile_id: str, totals: dict) -> dict | None:
    return _update(profile_id, lambda now: {"confidenceJson": json.dumps(add_totals(now["confidence"], totals))})


def add_badges(profile_id: str, earned: dict) -> dict | None:
    return _update(profile_id, lambda now: {"badgesJson": json.dumps(merge_badges(now["badges"], earned), ensure_ascii=False)})


def import_local(profile_id: str, local: dict) -> dict | None:
    """Brings over what one computer kept before this moved to the profile. Safe to repeat: counters
    take the larger number, confidence totals are taken only if the profile has none yet, medals keep
    their first date."""
    def change(now: dict) -> dict:
        sent = {**local, "repairs": max(int(local.get("repairs") or 0), int(local.get("dockings") or 0))}
        updates = {key: max(now[key], max(0, int(sent.get(key) or 0))) for key in COUNTERS}
        if sum(v["n"] for v in now["confidence"].values()) == 0:
            updates["confidenceJson"] = json.dumps(_totals(local.get("confidence")))
        updates["badgesJson"] = json.dumps(merge_badges(now["badges"], local.get("badges") or {}), ensure_ascii=False)
        return updates
    return _update(profile_id, change)
