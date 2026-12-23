"""Whole-library backups: every profile with its planets, notes, glossary, supply boxes and history, plus note images.

A backup is a zip with `pkps-backup.json` and the image files under `assets/`. It is written
automatically once a day into BACKUP_DIR (the newest BACKUP_KEEP are kept), and can be
downloaded or restored from the settings screen. Search vectors are left out: they are
rebuilt from the notes the next time search runs.
"""
import io
import json
import logging
import os
import re
import threading
import time
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from app.core.config import settings
from neo4j.exceptions import ConstraintError

from app.db.neo4j_client import DatabaseUnavailable, neo4j_client

logger = logging.getLogger("uvicorn.error")

FORMAT = "pkps-backup"
FORMAT_VERSION = 1
JSON_NAME = "pkps-backup.json"
ASSET_NAME = re.compile(r"^[A-Za-z0-9_-]{1,80}\.(png|jpg|gif|webp)$")

# label, parent label, relationship. Each child row stores its parent's id under "_parent".
CHILDREN = (
    ("Planet", "Profile", "OWNS"),
    ("Moon", "Planet", "HAS_MOON"),
    ("KnowledgeRecord", "Moon", "HAS_RECORD"),
    ("Question", "KnowledgeRecord", "HAS_QUESTION"),
    ("EncounterLog", "Moon", "HAS_ENCOUNTER_LOG"),
    ("Supply", "Moon", "HAS_SUPPLY"),
    ("Term", "Planet", "HAS_TERM"),
    ("StudyDay", "Profile", "HAS_DAY"),
    ("TalkLog", "Profile", "HAS_TALK"),
    ("ProgressDay", "Profile", "HAS_PROGRESS"),
    ("Concept", "Profile", "HAS_CONCEPT"),
    ("Capsule", "Profile", "HAS_CAPSULE"),
)

# Links that are not parent -> child: what notes and cards are about, and how concepts relate.
# Saved by the ids at both ends (under "_links"), put back after every node exists.
LINKS = (
    ("ABOUT", "KnowledgeRecord", "Concept"),
    ("ABOUT", "Term", "Concept"),
    ("CONCEPT_LINK", "Concept", "Concept"),
)


class EmptyLibrary(Exception):
    """There is no profile to back up."""


class BackupError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def _assets_dir() -> Path:
    path = Path(settings.ASSETS_DIR)
    path.mkdir(parents=True, exist_ok=True)
    return path


def backup_dir() -> Path:
    path = Path(settings.BACKUP_DIR)
    path.mkdir(parents=True, exist_ok=True)
    return path


# ---------- export ----------
def export_data(profile_id: str | None = None) -> dict:
    """Every node of every profile (or of one), each child carrying its parent's id."""
    data = {"format": FORMAT, "version": FORMAT_VERSION, "exportedAt": datetime.now(timezone.utc).isoformat()}
    with neo4j_client.get_session() as session:
        profiles = session.run(
            "MATCH (p:Profile) WHERE $id IS NULL OR p.id = $id RETURN properties(p) AS props ORDER BY p.createdAt",
            id=profile_id,
        )
        data["Profile"] = [row["props"] for row in profiles]
        ids = [p["id"] for p in data["Profile"]]
        for label, parent, rel in CHILDREN:
            rows = session.run(
                f"MATCH (root:Profile)-[*0..3]->(parent:{parent})-[:{rel}]->(n:{label}) WHERE root.id IN $ids "
                "RETURN DISTINCT parent.id AS parentId, properties(n) AS props",
                ids=ids,
            )
            data[label] = [{**row["props"], "_parent": row["parentId"]} for row in rows]
        concept_ids = [c["id"] for c in data["Concept"]]
        data["_links"] = []
        for rel, start, end in LINKS:
            rows = session.run(
                f"MATCH (a:{start})-[l:{rel}]->(b:{end}) WHERE b.id IN $ids "
                "RETURN a.id AS start, b.id AS end, properties(l) AS props",
                ids=concept_ids,
            )
            data["_links"] += [{"type": rel, "from": start, "to": end, "start": row["start"], "end": row["end"], "props": row["props"]}
                               for row in rows]
    return data


def build_zip(data: dict) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(JSON_NAME, json.dumps(data, ensure_ascii=False, indent=1))
        for path in sorted(_assets_dir().iterdir()):
            if path.is_file() and ASSET_NAME.match(path.name):
                archive.write(path, f"assets/{path.name}")
    return buffer.getvalue()


def counts(data: dict) -> dict:
    return {
        "profiles": len(data.get("Profile", [])),
        "planets": len(data.get("Planet", [])),
        "moons": len(data.get("Moon", [])),
        "records": len(data.get("KnowledgeRecord", [])),
        "terms": len(data.get("Term", [])),
    }


# ---------- restore ----------
def read_zip(file) -> tuple[dict, dict[str, bytes]]:
    damaged = "백업 파일 안에 학습 데이터가 없거나 손상되었습니다."
    try:
        archive = zipfile.ZipFile(file)
    except zipfile.BadZipFile as exc:
        raise BackupError("PKPS 백업 파일(.zip)이 아닙니다.") from exc
    with archive:
        try:
            # The size is checked before unpacking: a small zip can claim to hold gigabytes.
            if archive.getinfo(JSON_NAME).file_size > settings.MAX_BACKUP_BYTES:
                raise BackupError(damaged)
            data = json.loads(archive.read(JSON_NAME).decode("utf-8"))
        except (KeyError, ValueError, UnicodeDecodeError, zipfile.BadZipFile, RuntimeError, NotImplementedError) as exc:
            raise BackupError(damaged) from exc
        if not isinstance(data, dict) or data.get("format") != FORMAT:
            raise BackupError("PKPS 백업 파일이 아닙니다.")
        version = data.get("version", 0)
        if isinstance(version, bool) or not isinstance(version, int):
            raise BackupError(damaged)
        if version > FORMAT_VERSION:
            raise BackupError("더 새로운 버전의 PKPS에서 만든 백업입니다. 앱을 업데이트한 뒤 다시 시도해 주세요.")
        assets = {}
        try:
            for info in archive.infolist():
                name = info.filename.removeprefix("assets/")
                # Only flat image names: nothing can be written outside the assets folder.
                if info.filename.startswith("assets/") and ASSET_NAME.match(name) and info.file_size <= settings.MAX_IMAGE_BYTES:
                    assets[name] = archive.read(info)
        except (zipfile.BadZipFile, RuntimeError, NotImplementedError) as exc:
            raise BackupError("백업 파일의 이미지가 손상되었습니다.") from exc
    _validate(data)
    return data, assets


def _validate(data: dict):
    links = data.get("_links", [])
    if not isinstance(links, list) or any(
            not isinstance(l, dict) or (l.get("type"), l.get("from"), l.get("to")) not in LINKS
            or not isinstance(l.get("start"), str) or not isinstance(l.get("end"), str)
            or not isinstance(l.get("props", {}), dict)
            or any(not (v is None or isinstance(v, (str, int, float, bool))) for v in (l.get("props") or {}).values())
            for l in links):
        raise BackupError("백업 파일의 형식이 올바르지 않습니다.")
    for label in ("Profile", *(c[0] for c in CHILDREN)):
        rows = data.get(label, [])
        if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
            raise BackupError("백업 파일의 형식이 올바르지 않습니다.")
        for row in rows:
            for value in row.values():
                ok = value is None or isinstance(value, (str, int, float, bool)) or (
                    isinstance(value, list) and all(isinstance(v, (str, int, float, bool)) for v in value))
                if not ok:
                    raise BackupError("백업 파일의 형식이 올바르지 않습니다.")
    if any(not isinstance(p.get("id"), str) for p in data.get("Profile", [])):
        raise BackupError("백업 파일의 형식이 올바르지 않습니다.")


def restore(data: dict, assets: dict[str, bytes]) -> dict:
    """Puts every profile in the backup back. A profile already here with the same id is replaced
    as a whole; other profiles are left alone. All in one transaction, so a failure changes nothing."""
    profile_ids = [p["id"] for p in data.get("Profile", [])]
    try:
        _restore_graph(data, profile_ids)
    except ConstraintError as exc:
        # An id in the backup is already used by something outside the profiles being replaced.
        raise BackupError("백업의 일부 항목이 지금 있는 다른 프로필의 항목과 겹쳐서 되살리지 못했습니다. 바뀐 것은 없습니다.", 409) from exc
    folder = _assets_dir()
    for name, content in assets.items():
        target = folder / name
        if not target.exists():
            target.write_bytes(content)
    return counts(data)


def _restore_graph(data: dict, profile_ids: list[str]):
    with neo4j_client.get_session() as session:
        with session.begin_transaction() as tx:
            tx.run("MATCH (p:Profile) WHERE p.id IN $ids OPTIONAL MATCH (p)-[*1..5]->(n) DETACH DELETE n, p",
                   ids=profile_ids).consume()
            tx.run("UNWIND $rows AS row CREATE (p:Profile) SET p = row", rows=data.get("Profile", [])).consume()
            for label, parent, rel in CHILDREN:
                rows = [{"parentId": row.get("_parent"), "props": {k: v for k, v in row.items() if k != "_parent"}}
                        for row in data.get(label, [])]
                if rows:
                    tx.run(
                        f"UNWIND $rows AS row MATCH (parent:{parent} {{id: row.parentId}}) "
                        f"CREATE (parent)-[:{rel}]->(n:{label}) SET n = row.props",
                        rows=rows,
                    ).consume()
            for rel, start, end in LINKS:
                links = [{"start": l["start"], "end": l["end"], "props": l.get("props") or {}}
                         for l in data.get("_links", []) if l.get("type") == rel and l.get("from") == start and l.get("to") == end]
                if links:
                    tx.run(
                        f"UNWIND $links AS l MATCH (a:{start} {{id: l.start}}), (b:{end} {{id: l.end}}) "
                        f"CREATE (a)-[x:{rel}]->(b) SET x = l.props",
                        links=links,
                    ).consume()
            tx.commit()


# ---------- automatic daily backup ----------
def write_backup(prefix: str = "auto") -> Path:
    data = export_data()
    if prefix == "auto" and not data["Profile"]:
        # A database that is empty (a new or lost volume) has nothing worth keeping, and a run of
        # empty automatic backups would push the last good ones out of the kept set.
        raise EmptyLibrary()
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    path = backup_dir() / f"pkps-{prefix}-{stamp}.zip"
    # Written whole or not at all: a half-written zip would count as today's backup.
    temp = path.with_suffix(".tmp")
    temp.write_bytes(build_zip(data))
    os.replace(temp, path)
    _prune(prefix)
    return path


def _prune(prefix: str):
    # Per kind (auto, manual, before-restore). The backup just written always stays, even with
    # BACKUP_KEEP=0 (automatic backups off): a manual or safety backup must not vanish at once.
    files = sorted(backup_dir().glob(f"pkps-{prefix}-*.zip"), reverse=True)
    for old in files[max(settings.BACKUP_KEEP, 1):]:
        old.unlink(missing_ok=True)


def latest_backup() -> Path | None:
    files = sorted(backup_dir().glob("pkps-*.zip"), key=lambda p: p.stat().st_mtime, reverse=True)
    return files[0] if files else None


def _auto_backup_loop(stop: threading.Event):
    # Checks every 10 minutes (first after 30 s); backs up when the newest backup is a day old
    # and the database answers.
    wait = 30
    while not stop.wait(wait):
        wait = 600
        _refresh_reminder_snapshot()
        if settings.BACKUP_KEEP <= 0:
            continue
        latest = latest_backup()
        if latest and time.time() - latest.stat().st_mtime < 24 * 3600:
            continue
        try:
            path = write_backup()
            logger.info("Wrote automatic backup %s", path)
        except (DatabaseUnavailable, EmptyLibrary):
            continue
        except Exception:
            logger.exception("Automatic backup failed")
            continue
        # Only after a backup that holds them: images no note uses any more.
        try:
            from app.services.asset_cleanup import remove_unused_assets
            removed = remove_unused_assets()
            if removed:
                logger.info("Removed %d unused note images", len(removed))
        except Exception:
            logger.exception("Unused image cleanup failed")


def _refresh_reminder_snapshot():
    """Every 10 minutes while the backend runs: the review reminder's counts and today's progress per subject."""
    from app.services.progress_service import snapshot_progress
    from app.services.reminder_service import write_snapshot
    for name, job in (("Review reminder snapshot", write_snapshot), ("Progress snapshot", snapshot_progress)):
        try:
            job()
        except DatabaseUnavailable:
            return
        except Exception:
            logger.exception("%s failed", name)


def start_auto_backup() -> threading.Event:
    # Runs even with backups off (BACKUP_KEEP=0): it also refreshes the review reminder.
    stop = threading.Event()
    threading.Thread(target=_auto_backup_loop, args=(stop,), daemon=True, name="pkps-backup").start()
    return stop
