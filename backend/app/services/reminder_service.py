"""Daily review reminder: a due-count snapshot for the Windows notification, and its scheduled task.

While the backend runs it writes REMINDER_FILE: for every profile, how many notes and glossary
cards fall due on each date, plus the days studied. At the chosen time a Windows scheduled task
runs reminder.vbs -> reminder.ps1 (in the project folder), which reads only that file and shows
a notification, so Docker, Neo4j and the app can all be off by then. The counts follow the
sidebar forecast: memos never count, overdue items count today, terms never reviewed are due.
"""
import json
import logging
import os
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from app.core.config import settings
from app.db.neo4j_client import neo4j_client
from app.services.neo4j_service import neo4j_service

logger = logging.getLogger("uvicorn.error")

PROJECT_ROOT = Path(__file__).resolve().parents[3]
LAUNCHER = PROJECT_ROOT / "reminder.vbs"
TASK_NAME = "PKPS Review Reminder"
TIME = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
DEFAULT_TIME = "20:00"
ALWAYS_DUE = "1970-01-01"
STUDY_DAYS_KEPT = 400

# Records saved before review dates existed: due this long after creation, by review stage
# (same as LEGACY intervals in frontend/src/utils/reviewSchedule.ts).
LEGACY_INTERVALS = [timedelta(minutes=10), timedelta(days=1), timedelta(days=7), timedelta(days=30)]


class ReminderError(Exception):
    pass


# ---------- snapshot ----------
def record_due_date(record: dict, tz=None) -> str | None:
    """The local date a note comes up for review, or None (memo, or an old note past all stages)."""
    if record.get("sourceType") == "Memo" or not record.get("createdAt"):
        return None
    if record.get("nextReviewDate"):
        return str(record["nextReviewDate"])[:10]
    stage = int(record.get("reviewStage") or 0)
    if not 0 <= stage < len(LEGACY_INTERVALS):
        return None
    try:
        created = datetime.fromisoformat(str(record["createdAt"]).replace("Z", "+00:00"))
    except ValueError:
        return None
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    return (created + LEGACY_INTERVALS[stage]).astimezone(tz).date().isoformat()


def term_due_date(term: dict) -> str:
    return str(term.get("nextReviewDate") or ALWAYS_DUE)[:10]


def _local_date(stamp, tz=None) -> str | None:
    try:
        moment = datetime.fromisoformat(str(stamp).replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(tz).date().isoformat()


def build_snapshot(profiles: list[dict], records: list[dict], terms: list[dict], days: list[dict],
                   now: datetime | None = None, tz=None, exams: list[dict] | None = None,
                   capsules: list[dict] | None = None) -> dict:
    """Rows carry `profileId`; the result groups due counts by date for each profile.

    `exams` (planet, name, date) still ahead are listed too, soonest first, for the D-day line, and
    the local day each unopened time capsule arrives (`capsules`, sorted), for the capsule line.
    """
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(tz).date()
    oldest_day = (today - timedelta(days=STUDY_DAYS_KEPT)).isoformat()
    by_profile = {p["id"]: {"id": p["id"], "name": p.get("name") or "", "due": {}, "studyDays": [], "exams": [], "capsules": []} for p in profiles}
    for capsule in capsules or []:
        entry = by_profile.get(capsule.get("profileId"))
        day = _local_date(capsule.get("opensAt"), tz) if capsule.get("opensAt") else None
        if entry is not None and day and not capsule.get("openedAt"):
            entry["capsules"].append(day)
    for exam in exams or []:
        entry = by_profile.get(exam.get("profileId"))
        if entry is not None and exam.get("date") and str(exam["date"])[:10] >= today.isoformat():
            entry["exams"].append({"planet": exam.get("planet") or "", "name": exam.get("name") or "시험", "date": str(exam["date"])[:10]})

    def count(profile_id: str, due: str | None, kind: str):
        entry = by_profile.get(profile_id)
        if entry is None or due is None:
            return
        slot = entry["due"].setdefault(due, {"date": due, "records": 0, "terms": 0})
        slot[kind] += 1

    for record in records:
        count(record.get("profileId"), record_due_date(record, tz), "records")
    for term in terms:
        count(term.get("profileId"), term_due_date(term), "terms")
    for day in days:
        entry = by_profile.get(day.get("profileId"))
        if entry is not None and day.get("date") and str(day["date"]) >= oldest_day and (day.get("items") or 0) > 0:
            entry["studyDays"].append(str(day["date"])[:10])

    result = []
    for entry in by_profile.values():
        entry["due"] = sorted(entry["due"].values(), key=lambda slot: slot["date"])
        entry["studyDays"] = sorted(set(entry["studyDays"]))
        entry["exams"].sort(key=lambda exam: exam["date"])
        entry["capsules"].sort()
        result.append(entry)
    return {"version": 1, "writtenAt": now.isoformat(), "profiles": result}


def due_today(snapshot_profile: dict, today: str) -> tuple[int, int]:
    """(notes, terms) due on or before `today`; the same sum reminder.ps1 makes."""
    notes = sum(slot["records"] for slot in snapshot_profile["due"] if slot["date"] <= today)
    terms = sum(slot["terms"] for slot in snapshot_profile["due"] if slot["date"] <= today)
    return notes, terms


def _rows(query: str) -> list[dict]:
    with neo4j_client.get_session() as session:
        return [dict(row) for row in session.run(query)]


def collect_snapshot() -> dict:
    records = _rows(
        "MATCH (p:Profile)-[:OWNS]->(:Planet)-[:HAS_MOON]->(:Moon)-[:HAS_RECORD]->(r:KnowledgeRecord) "
        "RETURN p.id AS profileId, r.sourceType AS sourceType, r.createdAt AS createdAt, "
        "r.nextReviewDate AS nextReviewDate, r.reviewStage AS reviewStage"
    )
    terms = _rows("MATCH (p:Profile)-[:OWNS]->(:Planet)-[:HAS_TERM]->(t:Term) RETURN p.id AS profileId, t.nextReviewDate AS nextReviewDate")
    days = _rows("MATCH (p:Profile)-[:HAS_DAY]->(d:StudyDay) RETURN p.id AS profileId, d.date AS date, d.items AS items")
    exams = _rows("MATCH (p:Profile)-[:OWNS]->(pl:Planet) WHERE pl.examDate IS NOT NULL "
                  "RETURN p.id AS profileId, pl.name AS planet, pl.examName AS name, pl.examDate AS date")
    capsules = _rows("MATCH (p:Profile)-[:HAS_CAPSULE]->(c:Capsule) WHERE c.openedAt IS NULL "
                     "RETURN p.id AS profileId, c.opensAt AS opensAt, c.openedAt AS openedAt")
    return build_snapshot(neo4j_service.get_profiles(), records, terms, days, exams=exams, capsules=capsules)


def snapshot_path() -> Path:
    return Path(settings.REMINDER_FILE)


def write_snapshot(snapshot: dict | None = None) -> Path:
    """Writes the snapshot atomically, so the notification never reads half a file."""
    path = snapshot_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    data = snapshot if snapshot is not None else collect_snapshot()
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    os.replace(temp, path)
    return path


def snapshot_written_at() -> str | None:
    try:
        return json.loads(snapshot_path().read_text(encoding="utf-8")).get("writtenAt")
    except (OSError, ValueError):
        return None


# ---------- Windows scheduled task ----------
def supported() -> bool:
    return sys.platform == "win32"


def _powershell(script: str, env: dict[str, str] | None = None) -> str:
    """Runs a PowerShell snippet; values go in through environment variables, never into the code."""
    result = subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
        env={**os.environ, **(env or {})},
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if result.returncode != 0:
        raise ReminderError((result.stderr or result.stdout or "PowerShell 오류").strip()[:300])
    return result.stdout.strip()


_UTF8 = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; "

_READ_TASK = _UTF8 + """
$task = Get-ScheduledTask -TaskName $env:PKPS_TASK -ErrorAction SilentlyContinue
if ($task -and $task.Triggers.Count -gt 0) { ([datetime]$task.Triggers[0].StartBoundary).ToString('HH:mm') }
"""

_REGISTER_TASK = _UTF8 + """
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"' + $env:PKPS_LAUNCHER + '"')
$trigger = New-ScheduledTaskTrigger -Daily -At ([datetime]::ParseExact($env:PKPS_TIME, 'HH:mm', $null))
$options = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName $env:PKPS_TASK -Action $action -Trigger $trigger -Settings $options -Description 'PKPS: today''s review count' -Force | Out-Null
"""

_REMOVE_TASK = _UTF8 + """
if (Get-ScheduledTask -TaskName $env:PKPS_TASK -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $env:PKPS_TASK -Confirm:$false }
"""


def get_state() -> dict:
    state = {"supported": supported(), "enabled": False, "time": DEFAULT_TIME, "snapshotAt": snapshot_written_at()}
    if not state["supported"]:
        return state
    time = _powershell(_READ_TASK, {"PKPS_TASK": TASK_NAME})
    if TIME.match(time):
        state.update(enabled=True, time=time)
    return state


def set_state(enabled: bool, time: str) -> dict:
    if not supported():
        raise ReminderError("복습 알림은 Windows에서만 쓸 수 있습니다.")
    if not TIME.match(time):
        raise ReminderError("시각은 HH:MM 형식이어야 합니다.")
    if enabled:
        if not LAUNCHER.exists():
            raise ReminderError(f"알림 스크립트를 찾지 못했습니다: {LAUNCHER}")
        _write_snapshot_quietly()
        _powershell(_REGISTER_TASK, {"PKPS_TASK": TASK_NAME, "PKPS_TIME": time, "PKPS_LAUNCHER": str(LAUNCHER)})
    else:
        _powershell(_REMOVE_TASK, {"PKPS_TASK": TASK_NAME})
    return get_state()


def show_now():
    """Shows the notification right away (always, even with nothing due) to check how it looks."""
    if not supported():
        raise ReminderError("복습 알림은 Windows에서만 쓸 수 있습니다.")
    if not LAUNCHER.exists():
        raise ReminderError(f"알림 스크립트를 찾지 못했습니다: {LAUNCHER}")
    _write_snapshot_quietly()
    subprocess.Popen(["wscript.exe", str(LAUNCHER), "/force"], creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def _write_snapshot_quietly():
    try:
        write_snapshot()
    except Exception:
        logger.exception("Could not write the review reminder snapshot")
