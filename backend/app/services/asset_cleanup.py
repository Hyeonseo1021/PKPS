"""Removes note images (sketches) that no record uses any more.

A deleted record's own images go right away, and so do images taken out of a note when the
edit is saved. Everything else (sketches in a draft that was never saved, images of deleted moons, planets
or profiles) is swept once a day, after the automatic backup, and only when the file is
at least a day old, so a sketch in a note being written now is never touched.
"""
import logging
import re
import time
from pathlib import Path

from app.core.config import settings
from app.db.neo4j_client import neo4j_client

logger = logging.getLogger("uvicorn.error")

ASSET_FILE = re.compile(r"^[A-Za-z0-9_-]{1,80}\.(?:png|jpg|gif|webp)$")
ASSET_REF = re.compile(r"/assets/([A-Za-z0-9_-]{1,80}\.(?:png|jpg|gif|webp))")
MIN_AGE_SECONDS = 24 * 3600


def asset_names(html: str | None) -> set[str]:
    """Image file names a note's HTML points to (stored `/assets/x.png` or a full address)."""
    return set(ASSET_REF.findall(html or ""))


def referenced_assets() -> set[str]:
    """Every image name any record of any profile still uses. Raises if the database can't answer."""
    query = "MATCH (r:KnowledgeRecord) WHERE r.content CONTAINS '/assets/' RETURN r.content AS content"
    with neo4j_client.get_session() as session:
        rows = list(session.run(query))
    names: set[str] = set()
    for row in rows:
        names |= asset_names(row["content"])
    return names


def remove_unused_assets(only: set[str] | None = None, min_age_seconds: float = MIN_AGE_SECONDS) -> list[str]:
    """Deletes image files nobody references. `only` limits it to those names (a deleted record's)."""
    folder = Path(settings.ASSETS_DIR)
    if not folder.is_dir():
        return []
    candidates = [p for p in folder.iterdir() if p.is_file() and ASSET_FILE.match(p.name)]
    if only is not None:
        candidates = [p for p in candidates if p.name in only]
    if not candidates:
        return []
    in_use = referenced_assets()
    now = time.time()
    removed = []
    for path in candidates:
        if path.name in in_use:
            continue
        try:
            if now - path.stat().st_mtime < min_age_seconds:
                continue
            path.unlink()
            removed.append(path.name)
        except OSError:
            logger.warning("Could not remove unused image %s", path.name)
    return removed


def remove_record_assets(html: str | None) -> list[str]:
    """After a record is deleted: its images go now, unless another record uses them too."""
    return _remove_now(asset_names(html))


def remove_dropped_assets(old_html: str | None, new_html: str | None) -> list[str]:
    """After an edit is saved: images that were in the note and no longer are go now,
    unless another record uses them too."""
    return _remove_now(asset_names(old_html) - asset_names(new_html))


def _remove_now(names: set[str]) -> list[str]:
    if not names:
        return []
    try:
        return remove_unused_assets(only=names, min_age_seconds=0)
    except Exception:
        # The record is already saved or gone; the daily sweep will try again.
        logger.exception("Could not clean up images no record uses")
        return []
