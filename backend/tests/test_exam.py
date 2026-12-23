import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app.api import planets
from app.services import exam_service
from app.services.srs import cap_for_exam, exam_plan, schedule_after_review

KST = timezone(timedelta(hours=9))
NOW = datetime(2026, 12, 15, 3, 0, tzinfo=timezone.utc)  # 12:00 on the 15th in Seoul


class CapTests(unittest.TestCase):
    def test_reviews_stay_before_the_exam(self):
        self.assertEqual(cap_for_exam("2026-12-30", "2026-12-20", "2026-12-15"), "2026-12-19")
        self.assertEqual(cap_for_exam("2026-12-17", "2026-12-20", "2026-12-15"), "2026-12-17")

    def test_exam_tomorrow_or_past_or_none(self):
        self.assertEqual(cap_for_exam("2026-12-30", "2026-12-16", "2026-12-15"), "2026-12-16")  # never today
        self.assertEqual(cap_for_exam("2026-12-30", "2026-12-15", "2026-12-15"), "2026-12-30")
        self.assertEqual(cap_for_exam("2026-12-30", "2026-12-01", "2026-12-15"), "2026-12-30")
        self.assertEqual(cap_for_exam("2026-12-30", None, "2026-12-15"), "2026-12-30")

    def test_schedule_applies_the_cap_but_keeps_the_interval(self):
        item = {"reviewStage": 3, "interval": 15, "easeFactor": 2.5, "nextReviewDate": "2026-12-15"}
        result = schedule_after_review(item, 5, now=NOW, tz=KST, exam_date="2026-12-20")
        self.assertEqual(result["nextReviewDate"], "2026-12-19")
        self.assertGreater(result["interval"], 15)
        free = schedule_after_review(item, 5, now=NOW, tz=KST)
        self.assertGreater(free["nextReviewDate"], "2026-12-30")


class PlanTests(unittest.TestCase):
    def test_late_items_spread_weakest_first(self):
        items = [{"id": f"r{i}", "nextReviewDate": "2027-01-10", "weakness": i} for i in range(6)]
        items.append({"id": "early", "nextReviewDate": "2026-12-17", "weakness": 99})
        items.append({"id": "new", "nextReviewDate": None, "weakness": 99})
        plan = exam_plan(items, "2026-12-19", "2026-12-15")  # days: 16, 17, 18
        self.assertNotIn("early", plan)
        self.assertNotIn("new", plan)
        self.assertEqual(plan["r5"], "2026-12-16")  # weakest first
        self.assertEqual(sorted(plan.values()), ["2026-12-16"] * 2 + ["2026-12-17"] * 2 + ["2026-12-18"] * 2)

    def test_exam_tomorrow_uses_today_and_past_exam_does_nothing(self):
        items = [{"id": "a", "nextReviewDate": "2027-01-01", "weakness": 1}]
        self.assertEqual(exam_plan(items, "2026-12-16", "2026-12-15"), {"a": "2026-12-15"})
        self.assertEqual(exam_plan(items, "2026-12-15", "2026-12-15"), {})


class ServiceTests(unittest.TestCase):
    def session_with(self, found=True, notes=(), terms=()):
        session = MagicMock()
        responses = [MagicMock(single=MagicMock(return_value={"id": "p"} if found else None)), list(notes), list(terms)]
        session.run.side_effect = lambda *a, **k: responses.pop(0) if responses else MagicMock()
        client = MagicMock()
        client.get_session.return_value.__enter__.return_value = session
        return client, session

    def test_setting_an_exam_moves_late_reviews(self):
        client, session = self.session_with(
            notes=[{"id": "r1", "nextReviewDate": "2027-02-01", "understanding": 20}],
            terms=[{"id": "t1", "nextReviewDate": "2027-02-01", "ease": 2.5}, {"id": "t2", "nextReviewDate": None, "ease": None}])
        with patch.object(exam_service, "neo4j_client", client):
            result = exam_service.set_exam("pr", "p", "2026-12-20", "기말", today="2026-12-15")
        self.assertEqual(result, {"moved": 2})
        updates = [c for c in session.run.call_args_list if "UNWIND" in c.args[0]]
        self.assertEqual(len(updates), 2)
        self.assertEqual(updates[0].kwargs["rows"], [{"id": "r1", "date": "2026-12-16"}])

    def test_clearing_and_missing_planet(self):
        client, session = self.session_with()
        session.run.side_effect = None  # clearing reads nothing back
        session.run.return_value.single.return_value = {"id": "p"}
        with patch.object(exam_service, "neo4j_client", client):
            self.assertEqual(exam_service.set_exam("pr", "p", None, "x", today="2026-12-15"), {"moved": 0})
        self.assertIsNone(session.run.call_args_list[0].kwargs["examName"])
        # Reviews the exam had pulled forward are put back, for notes and for glossary cards.
        self.assertEqual(sum("preExamReview" in call.args[0] for call in session.run.call_args_list), 2)
        client, _ = self.session_with(found=False)
        with patch.object(exam_service, "neo4j_client", client):
            self.assertIsNone(exam_service.set_exam("pr", "p", "2026-12-20", None))

    def test_api_checks_the_date(self):
        with self.assertRaises(HTTPException):
            planets.set_exam("p", planets.ExamSettings(examDate="2026-02-30"), x_profile_id="pr")
        with patch.object(exam_service, "set_exam", return_value=None):
            with self.assertRaises(HTTPException) as caught:
                planets.set_exam("p", planets.ExamSettings(examDate="2026-12-20"), x_profile_id="pr")
        self.assertEqual(caught.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
