import json
import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from pydantic import ValidationError

from app.api import achievements as api
from app.services import achievement_service as ach


class PureTests(unittest.TestCase):
    def test_view_reads_and_cleans(self):
        v = ach.view({"crewPoints": 7, "confidenceJson": json.dumps({"sure": {"n": 3, "correct": 9}, "maybe": "x"}), "badgesJson": "{bad"})
        self.assertEqual(v["crewPoints"], 7)
        self.assertEqual(v["voyages"], 0)
        self.assertEqual(v["confidence"]["sure"], {"n": 3, "correct": 3})
        self.assertEqual(v["confidence"]["maybe"], {"n": 0, "correct": 0})
        self.assertEqual(v["badges"], {})

    def test_add_and_merge(self):
        base = ach.empty_totals()
        self.assertEqual(ach.add_totals(base, {"guess": {"n": 2, "correct": 1}})["guess"], {"n": 2, "correct": 1})
        merged = ach.merge_badges({"a": "2026-12-01"}, {"a": "2026-12-05", "b": "2026-12-06", "c": 3})
        self.assertEqual(merged, {"a": "2026-12-01", "b": "2026-12-06"})
        self.assertEqual(ach.merge_badges({"a": "2026-12-05"}, {"a": "2026-12-01"})["a"], "2026-12-01")


def fake_tx(props):
    """A session whose execute_write runs the work on a transaction holding `props`."""
    state = {"props": dict(props)}
    tx = MagicMock()

    def run(query, **kw):
        result = MagicMock()
        if "SET p +=" in query:
            state["props"].update(kw["updates"])
        result.single.return_value = {"props": dict(state["props"])}
        return result
    tx.run.side_effect = run
    session = MagicMock()
    session.execute_write.side_effect = lambda work: work(tx)
    client = MagicMock()
    client.get_session.return_value.__enter__.return_value = session
    return client, state


class ServiceTests(unittest.TestCase):
    def test_old_docking_count_is_read_as_repairs_and_settled_on_write(self):
        client, state = fake_tx({"dockings": 2, "badgesJson": json.dumps({"docking-1": "2026-12-22"})})
        with patch.object(ach, "neo4j_client", client):
            out = ach.add_badges("p", {"city-1": "2026-12-24"})
        self.assertEqual(out["repairs"], 2)
        self.assertEqual(out["badges"], {"repair-1": "2026-12-22", "city-1": "2026-12-24"})
        self.assertEqual((state["props"]["repairs"], state["props"]["dockings"]), (2, None))


    def test_confidence_adds_up(self):
        client, state = fake_tx({"confidenceJson": json.dumps({"sure": {"n": 1, "correct": 1}})})
        with patch.object(ach, "neo4j_client", client):
            out = ach.add_confidence("p", {"sure": {"n": 2, "correct": 0}, "guess": {"n": 1, "correct": 1}})
        self.assertEqual(out["confidence"]["sure"], {"n": 3, "correct": 1})
        self.assertEqual(json.loads(state["props"]["confidenceJson"])["guess"], {"n": 1, "correct": 1})

    def test_import_is_safe_to_repeat(self):
        client, state = fake_tx({"voyages": 5, "badgesJson": json.dumps({"first-landing": "2026-12-20"})})
        local = {"crewPoints": 20, "voyages": 3, "dockings": 1, "alignments": 0,
                 "confidence": {"sure": {"n": 4, "correct": 3}}, "badges": {"first-landing": "2026-12-22", "city-1": "2026-12-21"}}
        with patch.object(ach, "neo4j_client", client):
            once = ach.import_local("p", local)
            twice = ach.import_local("p", local)
        self.assertEqual(once, twice)
        self.assertEqual((twice["crewPoints"], twice["voyages"], twice["repairs"]), (20, 5, 1))
        self.assertEqual(twice["confidence"]["sure"], {"n": 4, "correct": 3})
        self.assertEqual(twice["badges"], {"first-landing": "2026-12-20", "city-1": "2026-12-21"})

    def test_missing_profile(self):
        session = MagicMock()
        session.execute_write.side_effect = lambda work: work(MagicMock(run=MagicMock(return_value=MagicMock(single=MagicMock(return_value=None)))))
        client = MagicMock()
        client.get_session.return_value.__enter__.return_value = session
        with patch.object(ach, "neo4j_client", client):
            self.assertIsNone(ach.add_badges("nobody", {"a": "x"}))

    def test_count_only_known_counters(self):
        with self.assertRaises(ValueError):
            ach.count("p", "hacks", 1)


class ApiTests(unittest.TestCase):
    def test_validation(self):
        with self.assertRaises(ValidationError):
            api.CountIn(key="crewPoints")
        with self.assertRaises(ValidationError):
            api.CountIn(key="voyages", by=0)
        self.assertEqual(api.ImportIn().confidence.sure.n, 0)

    def test_404(self):
        with patch.object(ach, "get", return_value=None), self.assertRaises(HTTPException) as e:
            api.get_achievements("p")
        self.assertEqual(e.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
