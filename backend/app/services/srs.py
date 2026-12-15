"""SM-2 style spaced repetition shared by records, terms and practice results."""

from datetime import date, datetime, timedelta, timezone


def next_review(stage: int, interval: int, ease: float, score: int, now: datetime | None = None, tz=None) -> dict:
    """Next schedule after a review scored 1 (forgot) to 5 (perfect)."""
    stage = int(stage or 0)
    interval = int(interval or 1)
    ease = float(ease or 2.5)
    if score < 3:
        new_stage, new_interval = 0, 1
    else:
        new_stage = min(stage + 1, 100)
        new_interval = 1 if stage == 0 else 6 if stage == 1 else min(round(interval * ease), 3650)
    new_ease = max(1.3, min(3.0, ease + 0.1 - (5 - score) * (0.08 + (5 - score) * 0.02)))
    reviewed_at = now or datetime.now(timezone.utc)
    # Due dates are calendar days in the learner's own time zone (the backend runs on
    # their computer), so a review at 8 a.m. in Seoul doesn't land on yesterday's UTC date.
    local_day = reviewed_at.astimezone(tz).date()
    return {
        "reviewStage": new_stage,
        "interval": new_interval,
        "easeFactor": new_ease,
        "reviewedAt": reviewed_at.isoformat(),
        "nextReviewDate": (local_day + timedelta(days=new_interval)).isoformat(),
    }


def cap_for_exam(next_date: str, exam_date: str | None, today: str) -> str:
    """Before an exam, no review is put off past the day before it (never earlier than tomorrow).

    The interval itself is kept, so normal spacing resumes once the exam has passed.
    """
    if not exam_date or today >= exam_date:
        return next_date
    eve = (date.fromisoformat(exam_date) - timedelta(days=1)).isoformat()
    tomorrow = (date.fromisoformat(today) + timedelta(days=1)).isoformat()
    return min(next_date, max(eve, tomorrow))


def exam_plan(items: list[dict], exam_date: str, today: str) -> dict[str, str]:
    """New dates (by item id) so everything not otherwise seen before the exam is reviewed once first.

    Items whose review already falls before the exam keep their date. The rest are spread
    evenly over the days from tomorrow to the day before the exam (today when the exam is
    tomorrow), weakest first. `items` carry id, nextReviewDate and weakness (higher = weaker).
    """
    if today >= exam_date:
        return {}
    eve = date.fromisoformat(exam_date) - timedelta(days=1)
    first = date.fromisoformat(today) + timedelta(days=1)
    if eve < first:
        first = eve  # exam tomorrow: today is the only day left
    days = [(first + timedelta(days=i)).isoformat() for i in range((eve - first).days + 1)]
    late = [item for item in items if item.get("nextReviewDate") and str(item["nextReviewDate"])[:10] > eve.isoformat()]
    late.sort(key=lambda item: (-float(item.get("weakness") or 0), str(item.get("id"))))
    return {item["id"]: days[index * len(days) // len(late)] for index, item in enumerate(late)}


def schedule_after_review(item: dict, score: int, now: datetime | None = None, tz=None, exam_date: str | None = None) -> dict:
    """Schedule fields to save after practising a record (or term) that may not be due yet.

    Only a review on or after the due date moves the schedule forward. Practising early (a
    planet session, "retry the wrong ones", a talk) would otherwise stretch the interval each
    time: three early rounds in one day took a new note from 1 to 15 days. Early practice that
    goes badly still brings the review forward to tomorrow; early practice that goes well
    leaves the schedule as it was.
    """
    schedule = next_review(item.get("reviewStage"), item.get("interval"), item.get("easeFactor"), score, now, tz)
    due = item.get("nextReviewDate")
    today = (now or datetime.now(timezone.utc)).astimezone(tz).date().isoformat()
    if due and str(due)[:10] > today:
        if score >= 3:
            return {"reviewedAt": schedule["reviewedAt"]}
        # Forgot before the date came: start over, but never push the date later than it was.
        if schedule["nextReviewDate"] > str(due)[:10]:
            schedule["nextReviewDate"] = str(due)[:10]
    schedule["nextReviewDate"] = cap_for_exam(schedule["nextReviewDate"], exam_date, today)
    return schedule


# Flashcard buttons map onto the same 1-5 scale.
GRADE_SCORES = {"again": 1, "hard": 3, "good": 4, "easy": 5}


def blend_understanding(current: int | None, score: int) -> int:
    """Moves a record's understanding (0-100) toward what a review scored (1-5 -> 0-100).

    Weighted 70/30 so one bad or lucky round nudges the number instead of overwriting
    what the learner set themselves.
    """
    current = 50 if current is None else int(current)
    target = (max(1, min(5, score)) - 1) * 25
    return max(0, min(100, round(current * 0.7 + target * 0.3)))


def local_today(tz=None) -> str:
    """Today's date on the learner's computer, as YYYY-MM-DD."""
    return datetime.now(timezone.utc).astimezone(tz).date().isoformat()
