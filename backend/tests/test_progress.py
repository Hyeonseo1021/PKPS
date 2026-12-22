import unittest
from unittest.mock import MagicMock, patch

from app.api import practice as practice_api
from app.services import backup_service, progress_service


def client_returning(rows=None, single=None):
    session = MagicMock()
    result = MagicMock()
    result.__iter__ = lambda self: iter(rows or [])
    result.single.return_value = single
    session.run.return_value = result
    client = MagicMock()
    client.get_session.return_value.__enter__.return_value = session
    return client, session


class ProgressTests(unittest.TestCase):
    def test_snapshot_writes_one_point_per_subject_and_day(self):
        client, session = client_returning(single={"written": 2})
        with patch.object(progress_service, "neo4j_client", client):
            self.assertEqual(progress_service.snapshot_progress("2026-12-15"), 2)
        query, kwargs = session.run.call_args.args[0], session.run.call_args.kwargs
        self.assertIn("MERGE (profile)-[:HAS_PROGRESS]->(s:ProgressDay {date: $date, planetId: p.id})", query)
        self.assertIn("'Memo'", query)
        self.assertEqual(kwargs, {"date": "2026-12-15", "mastered": 4})

    def test_points_are_grouped_by_subject(self):
        rows = [{"s": {"date": "2026-12-14", "planetId": "a", "understanding": 40}},
                {"s": {"date": "2026-12-15", "planetId": "a", "understanding": 55}},
                {"s": {"date": "2026-12-15", "planetId": "b", "understanding": 70}}]
        client, _ = client_returning(rows=rows)
        with patch.object(progress_service, "neo4j_client", client):
            result = progress_service.progress("p", "2026-12-01")
        self.assertEqual([p["understanding"] for p in result["a"]], [40, 55])
        self.assertEqual(result["b"], [{"date": "2026-12-15", "understanding": 70}])

    def test_api_and_backup_include_progress(self):
        with patch.object(progress_service, "progress", return_value={"a": []}) as read:
            self.assertEqual(practice_api.get_progress(days=30, x_profile_id="p"), {"planets": {"a": []}})
        self.assertEqual(read.call_args.args[0], "p")
        self.assertIn(("ProgressDay", "Profile", "HAS_PROGRESS"), backup_service.CHILDREN)

    def test_periodic_refresh_runs_both_jobs(self):
        with patch("app.services.reminder_service.write_snapshot") as reminder, \
             patch("app.services.progress_service.snapshot_progress") as snapshot:
            backup_service._refresh_reminder_snapshot()
        reminder.assert_called_once()
        snapshot.assert_called_once()


if __name__ == "__main__":
    unittest.main()


class MissTests(unittest.TestCase):
    def test_session_answers_become_updates(self):
        from app.services.practice_service import miss_updates
        updates = miss_updates([
            {"kind": "record", "id": "a", "correct": False}, {"kind": "record", "id": "a", "correct": False},
            {"kind": "term", "id": "a", "correct": True},
            {"kind": "record", "id": "b", "correct": False}, {"kind": "record", "id": "b", "correct": True},
        ])
        by = {(u["kind"], u["id"]): u for u in updates}
        self.assertEqual(by[("record", "a")], {"kind": "record", "id": "a", "misses": 2, "reset": False})
        self.assertEqual(by[("term", "a")]["reset"], True)
        self.assertEqual((by[("record", "b")]["misses"], by[("record", "b")]["reset"]), (1, True))

    def test_confidence_changes_what_a_miss_or_hit_means(self):
        from app.services.practice_service import miss_updates
        updates = miss_updates([
            {"kind": "record", "id": "sure-wrong", "correct": False, "confidence": "sure"},
            {"kind": "record", "id": "maybe-wrong", "correct": False, "confidence": "maybe"},
            {"kind": "record", "id": "lucky", "correct": True, "confidence": "guess"},
            {"kind": "record", "id": "known", "correct": True, "confidence": "sure"},
            {"kind": "term", "id": "plain", "correct": True, "confidence": None},
        ])
        by = {u["id"]: (u["misses"], u["reset"]) for u in updates}
        self.assertEqual(by, {"sure-wrong": (2, False), "maybe-wrong": (1, False), "lucky": (0, False), "known": (0, True), "plain": (0, True)})

    def test_outcome_confidence_is_optional_and_checked(self):
        from pydantic import ValidationError
        from app.api.practice import Outcome
        self.assertIsNone(Outcome(kind="record", id="r", correct=True).confidence)
        self.assertEqual(Outcome(kind="term", id="t", correct=False, confidence="sure").confidence, "sure")
        with self.assertRaises(ValidationError):
            Outcome(kind="term", id="t", correct=False, confidence="very")

    def test_outcomes_write_records_and_terms_separately(self):
        from app.services import practice_service as ps
        client, session = client_returning(single={"changed": 1})
        with patch.object(ps, "neo4j_client", client):
            changed = ps.practice_service.record_outcomes("p", [
                {"kind": "record", "id": "r", "correct": False}, {"kind": "term", "id": "t", "correct": True}], now="T")
        self.assertEqual(changed, 2)
        queries = [c.args[0] for c in session.run.call_args_list]
        self.assertIn("HAS_RECORD", queries[0])
        self.assertIn("HAS_TERM", queries[1])
        self.assertEqual(session.run.call_args_list[0].kwargs["rows"], [{"kind": "record", "id": "r", "misses": 1, "reset": False}])
        self.assertEqual(session.run.call_args_list[0].kwargs["cap"], 10)

    def test_api_passes_profile_and_answers(self):
        with patch.object(practice_api.practice_service, "record_outcomes", return_value=3) as save:
            result = practice_api.save_outcomes(practice_api.Outcomes(outcomes=[{"kind": "term", "id": "t", "correct": False}]), x_profile_id="p")
        self.assertEqual(result, {"changed": 3})
        self.assertEqual(save.call_args.args, ("p", [{"kind": "term", "id": "t", "correct": False, "confidence": None}]))

    def test_records_carry_miss_fields(self):
        from app.models.schemas import KnowledgeRecord
        record = KnowledgeRecord(id="r", moonId="m", title="t", summary="", content="", tags=[], understandingLevel=1,
                                 createdAt="c", updatedAt="u", missCount=2, missedAt="2026-12-16T00:00:00Z")
        self.assertEqual(record.missCount, 2)
