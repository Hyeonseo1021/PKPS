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
