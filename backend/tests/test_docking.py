import json
import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app.api import docking as api
from app.services import docking_service as ds
from app.services.ai_service import AIServiceError

STEPS = ["순전파로 출력 계산", "손실 계산", "출력층 기울기 계산", "체인 룰로 뒤로 전달", "가중치 갱신"]


def client_with(rows):
    """A fake database: each run() answers the next of `rows` (single() and iteration)."""
    session = MagicMock()
    answers = list(rows)

    def run(*args, **kwargs):
        result = MagicMock()
        value = answers.pop(0) if answers else None
        result.single.return_value = value
        result.__iter__.return_value = iter(value if isinstance(value, list) else [])
        return result
    session.run.side_effect = run
    client = MagicMock()
    client.get_session.return_value.__enter__.return_value = session
    return client, session


def row(**extra):
    base = {"id": "r1", "title": "역전파", "summary": "", "content": "<p>순전파 뒤 손실을 구하고 뒤로 전달</p>",
            "steps": None, "key": None, "process": None, "language": "ko", "moonId": "m1"}
    return {**base, **extra}


class CleanTests(unittest.TestCase):
    def test_keeps_four_to_seven(self):
        self.assertEqual(ds.clean_steps({"process": " 역전파 ", "steps": ["1. a", "2) b", "- c", "d", "d", ""]}), ("역전파", ["a", "b", "c", "d"]))
        self.assertEqual(ds.clean_steps({"process": "x", "steps": ["a", "b", "c"]}), ("", []))
        self.assertEqual(len(ds.clean_steps({"steps": [str(i) * 2 for i in range(10)]})[1]), ds.MAX_STEPS)
        self.assertEqual(ds.clean_steps(["a"]), ("", []))


class RecordTests(unittest.TestCase):
    @patch.object(ds, "_json_reply", return_value={"process": "역전파", "steps": STEPS})
    def test_asks_once_then_uses_the_saved_steps(self, reply):
        client, session = client_with([row(), None])
        with patch.object(ds, "neo4j_client", client):
            first = ds.steps_for_record("p", "r1")
        self.assertEqual(first["steps"], STEPS)
        saved = session.run.call_args_list[1].kwargs
        self.assertEqual(json.loads(saved["steps"]), STEPS)
        key = saved["key"]
        client, _ = client_with([row(steps=saved["steps"], key=key, process="역전파")])
        with patch.object(ds, "neo4j_client", client):
            again = ds.steps_for_record("p", "r1")
        self.assertEqual(again["steps"], STEPS)
        self.assertEqual(reply.call_count, 1)

    @patch.object(ds, "_json_reply", return_value={"process": "", "steps": []})
    def test_changed_text_asks_again_and_remembers_none(self, reply):
        client, session = client_with([row(steps=json.dumps(STEPS), key="old"), None])
        with patch.object(ds, "neo4j_client", client):
            out = ds.steps_for_record("p", "r1")
        self.assertEqual(out["steps"], [])
        self.assertEqual(session.run.call_args_list[1].kwargs["steps"], "[]")
        self.assertEqual(reply.call_count, 1)

    def test_missing_note(self):
        client, _ = client_with([None])
        with patch.object(ds, "neo4j_client", client):
            self.assertIsNone(ds.steps_for_record("p", "x"))


class MissionTests(unittest.TestCase):
    def test_moon_tries_notes_until_one_has_steps(self):
        client, _ = client_with([[{"id": "a"}, {"id": "b"}, {"id": "c"}]])
        results = {"a": {"steps": []}, "b": {"steps": STEPS, "recordId": "b"}}
        with patch.object(ds, "neo4j_client", client), patch.object(ds, "steps_for_record", side_effect=lambda p, r: results[r]) as one:
            self.assertEqual(ds.mission("p", None, "m")["recordId"], "b")
        self.assertEqual(one.call_count, 2)

    def test_moon_without_notes_or_with_failing_model(self):
        client, _ = client_with([[]])
        with patch.object(ds, "neo4j_client", client):
            self.assertIsNone(ds.mission("p", None, "m"))
        client, _ = client_with([[{"id": "a"}]])
        with patch.object(ds, "neo4j_client", client), patch.object(ds, "steps_for_record", side_effect=AIServiceError("down")):
            with self.assertRaises(AIServiceError):
                ds.mission("p", None, "m")


class ApiTests(unittest.TestCase):
    def test_needs_one(self):
        with self.assertRaises(ValueError):
            api.MissionIn()

    def test_errors(self):
        with patch.object(ds, "mission", return_value=None), self.assertRaises(HTTPException) as e:
            api.mission(api.MissionIn(moonId="m"), "p")
        self.assertEqual(e.exception.status_code, 404)
        with patch.object(ds, "mission", side_effect=AIServiceError("x", 503)), self.assertRaises(HTTPException) as e:
            api.mission(api.MissionIn(recordId="r"), "p")
        self.assertEqual(e.exception.status_code, 503)


if __name__ == "__main__":
    unittest.main()
