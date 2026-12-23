import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app.api import reminder as reminder_api
from app.services import reminder_service as rs

KST = timezone(timedelta(hours=9))
NOW = datetime(2026, 12, 15, 11, 0, tzinfo=timezone.utc)  # 20:00 in Seoul
PROFILES = [{"id": "p1", "name": "현서"}, {"id": "p2", "name": "손님"}]


class SnapshotTests(unittest.TestCase):
    def test_counts_follow_the_forecast_rules(self):
        records = [
            {"profileId": "p1", "createdAt": "2026-12-01T00:00:00Z", "nextReviewDate": "2026-12-14"},  # overdue
            {"profileId": "p1", "createdAt": "2026-12-01T00:00:00Z", "nextReviewDate": "2026-12-15"},  # today
            {"profileId": "p1", "createdAt": "2026-12-01T00:00:00Z", "nextReviewDate": "2026-12-18"},  # later
            {"profileId": "p1", "createdAt": "2026-12-01T00:00:00Z", "nextReviewDate": None, "sourceType": "Memo"},
            {"profileId": "p2", "createdAt": "2026-12-15T10:00:00Z", "reviewStage": 0},  # legacy: due in 10 min
            {"profileId": "ghost", "createdAt": "2026-12-01T00:00:00Z", "nextReviewDate": "2026-12-01"},
        ]
        terms = [{"profileId": "p1", "nextReviewDate": None}, {"profileId": "p1", "nextReviewDate": "2026-12-20"}]
        snap = rs.build_snapshot(PROFILES, records, terms, [], now=NOW, tz=KST)
        me, guest = snap["profiles"]
        self.assertEqual(rs.due_today(me, "2026-12-15"), (2, 1))
        self.assertEqual(rs.due_today(me, "2026-12-18"), (3, 1))
        self.assertEqual(rs.due_today(guest, "2026-12-15"), (1, 0))
        self.assertEqual([slot["date"] for slot in me["due"]], sorted(slot["date"] for slot in me["due"]))
        json.dumps(snap, ensure_ascii=False)  # the PowerShell side reads it as JSON

    def test_legacy_dates_use_the_local_day(self):
        # Created 23:30 UTC on the 14th = 08:30 on the 15th in Seoul; stage 1 is due a day later.
        record = {"createdAt": "2026-12-14T23:30:00Z", "reviewStage": 1}
        self.assertEqual(rs.record_due_date(record, KST), "2026-12-16")
        self.assertIsNone(rs.record_due_date({"createdAt": "2026-12-14T00:00:00Z", "reviewStage": 4}, KST))
        self.assertIsNone(rs.record_due_date({"createdAt": "nope"}, KST))

    def test_study_days_keep_only_days_with_work(self):
        days = [{"profileId": "p1", "date": "2026-12-14", "items": 5}, {"profileId": "p1", "date": "2026-12-13", "items": 0},
                {"profileId": "p1", "date": "2024-01-01", "items": 3}]
        snap = rs.build_snapshot(PROFILES[:1], [], [], days, now=NOW, tz=KST)
        self.assertEqual(snap["profiles"][0]["studyDays"], ["2026-12-14"])

    def test_snapshot_file_is_replaced_whole(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(rs.settings, "REMINDER_FILE", str(Path(folder) / "d" / "due.json")):
            rs.write_snapshot({"version": 1, "writtenAt": "x", "profiles": []})
            rs.write_snapshot({"version": 1, "writtenAt": "y", "profiles": []})
            self.assertEqual(rs.snapshot_written_at(), "y")
            self.assertEqual([p.name for p in (Path(folder) / "d").iterdir()], ["due.json"])


class TaskTests(unittest.TestCase):
    def test_off_windows_it_says_unsupported(self):
        with patch.object(rs, "supported", return_value=False):
            self.assertFalse(rs.get_state()["supported"])
            with self.assertRaises(rs.ReminderError):
                rs.set_state(True, "20:00")

    def test_register_passes_values_by_environment(self):
        with patch.object(rs, "supported", return_value=True), patch.object(rs, "_write_snapshot_quietly"), \
             patch.object(rs, "_powershell", side_effect=["", "21:30"]) as ps, \
             patch.object(rs, "LAUNCHER", MagicMock(exists=lambda: True, __str__=lambda self: r"C:\PKPS\reminder.vbs")):
            state = rs.set_state(True, "21:30")
        script, env = ps.call_args_list[0].args
        self.assertNotIn("21:30", script)
        self.assertEqual(env["PKPS_TIME"], "21:30")
        self.assertEqual(env["PKPS_TASK"], rs.TASK_NAME)
        self.assertEqual(state["enabled"], True)
        self.assertEqual(state["time"], "21:30")

    def test_turning_off_removes_the_task(self):
        with patch.object(rs, "supported", return_value=True), patch.object(rs, "_powershell", side_effect=["", ""]) as ps:
            state = rs.set_state(False, "20:00")
        self.assertIn("Unregister-ScheduledTask", ps.call_args_list[0].args[0])
        self.assertFalse(state["enabled"])

    def test_bad_time_is_refused(self):
        with patch.object(rs, "supported", return_value=True):
            with self.assertRaises(rs.ReminderError):
                rs.set_state(True, "25:00")

    def test_api_turns_errors_into_400(self):
        with patch.object(rs, "get_state", side_effect=rs.ReminderError("x")):
            with self.assertRaises(HTTPException) as caught:
                reminder_api.get_reminder()
        self.assertEqual(caught.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()


class ExamLineTests(unittest.TestCase):
    def test_upcoming_exams_are_listed_soonest_first(self):
        exams = [{"profileId": "p1", "planet": "물리", "name": "기말", "date": "2026-12-22"},
                 {"profileId": "p1", "planet": "화학", "name": None, "date": "2026-12-18"},
                 {"profileId": "p1", "planet": "옛날", "name": "중간", "date": "2026-10-01"}]
        snap = rs.build_snapshot(PROFILES[:1], [], [], [], now=NOW, tz=KST, exams=exams)
        self.assertEqual(snap["profiles"][0]["exams"], [
            {"planet": "화학", "name": "시험", "date": "2026-12-18"},
            {"planet": "물리", "name": "기말", "date": "2026-12-22"},
        ])
        self.assertEqual(rs.build_snapshot(PROFILES[:1], [], [], [], now=NOW, tz=KST)["profiles"][0]["exams"], [])

    def test_capsule_arrival_days_in_local_time(self):
        capsules = [{"profileId": "p1", "opensAt": "2026-12-20T16:30:00Z", "openedAt": None},  # 12/21 01:30 in Seoul
                    {"profileId": "p1", "opensAt": "2026-12-14T00:00:00Z", "openedAt": None},
                    {"profileId": "p1", "opensAt": "2026-12-10T00:00:00Z", "openedAt": "2026-12-11T00:00:00Z"},
                    {"profileId": "p1", "opensAt": "not a date", "openedAt": None},
                    {"profileId": "zz", "opensAt": "2026-12-14T00:00:00Z", "openedAt": None}]
        snap = rs.build_snapshot(PROFILES[:1], [], [], [], now=NOW, tz=KST, capsules=capsules)
        self.assertEqual(snap["profiles"][0]["capsules"], ["2026-12-14", "2026-12-21"])
        self.assertEqual(rs.build_snapshot(PROFILES[:1], [], [], [], now=NOW, tz=KST)["profiles"][0]["capsules"], [])
