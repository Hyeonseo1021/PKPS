import unittest
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from pydantic import ValidationError

from app.api import capsules as api
from app.services import capsule_service as caps

NOW = datetime(2026, 12, 22, 6, 0, tzinfo=timezone.utc)


def session_with(*singles):
    session = MagicMock()
    session.run.return_value.single.side_effect = list(singles)
    client = MagicMock()
    client.get_session.return_value.__enter__.return_value = session
    return client, session


class ViewTests(unittest.TestCase):
    def test_sealed_until_opened(self):
        c = {"id": "c", "opensAt": "2026-12-30T00:00:00Z", "openedAt": None, "answerThen": "then", "noteThen": "note"}
        v = caps.view(c, NOW)
        self.assertFalse(v["due"])
        self.assertNotIn("answerThen", v)
        self.assertNotIn("noteThen", v)
        self.assertEqual(c["answerThen"], "then")

    def test_due_and_opened(self):
        self.assertTrue(caps.view({"opensAt": "2026-12-21T00:00:00Z", "openedAt": None}, NOW)["due"])
        opened = caps.view({"opensAt": "2026-12-21T00:00:00Z", "openedAt": "2026-12-22T00:00:00Z", "answerThen": "a"}, NOW)
        self.assertFalse(opened["due"])
        self.assertEqual(opened["answerThen"], "a")


class ServiceTests(unittest.TestCase):
    def test_bury_snapshots_the_note(self):
        client, session = session_with({"title": "분산", "summary": "퍼진 정도", "content": "<p>제곱 <b>평균</b></p>", "moonId": "m"}, None)
        with patch.object(caps, "neo4j_client", client):
            out = caps.bury("p", "r", " 왜? ", " 몰라 ", 30, NOW)
        saved = session.run.call_args_list[1].kwargs["capsule"]
        self.assertEqual(saved["question"], "왜?")
        self.assertEqual(saved["answerThen"], "몰라")
        self.assertEqual(saved["noteThen"], "퍼진 정도\n\n제곱 평균")
        self.assertEqual(saved["opensAt"], "2027-01-21T06:00:00Z")
        self.assertNotIn("answerThen", out)
        self.assertFalse(out["due"])

    def test_bury_unknown_record(self):
        client, _ = session_with(None)
        with patch.object(caps, "neo4j_client", client):
            self.assertIsNone(caps.bury("p", "r", "q", "", 14, NOW))

    def test_open_early_missing_and_ok(self):
        sealed = {"c": {"id": "c", "recordId": "r", "opensAt": "2026-12-30T00:00:00Z", "openedAt": None, "answerThen": "a", "noteThen": "n"}}
        client, _ = session_with(sealed)
        with patch.object(caps, "neo4j_client", client):
            self.assertEqual(caps.open_capsule("p", "c", "x", NOW), "early")
        client, _ = session_with(None)
        with patch.object(caps, "neo4j_client", client):
            self.assertIsNone(caps.open_capsule("p", "c", "x", NOW))
        ready = {"c": {**sealed["c"], "opensAt": "2026-12-01T00:00:00Z"}}
        client, session = session_with(ready, {"title": "t", "summary": "", "content": "<p>지금</p>"})
        with patch.object(caps, "neo4j_client", client):
            out = caps.open_capsule("p", "c", " 이제 알아 ", NOW)
        self.assertEqual((out["answerThen"], out["noteThen"], out["noteNow"], out["answerNow"]), ("a", "n", "지금", "이제 알아"))
        self.assertEqual(session.run.call_args_list[1].kwargs["openedAt"], "2026-12-22T06:00:00Z")

    def test_open_when_note_was_deleted(self):
        ready = {"c": {"id": "c", "recordId": "r", "opensAt": "2026-12-01T00:00:00Z", "openedAt": "2026-12-10T00:00:00Z", "answerThen": "a"}}
        client, session = session_with(ready, None)
        with patch.object(caps, "neo4j_client", client):
            out = caps.open_capsule("p", "c", "", NOW)
        self.assertIsNone(out["noteNow"])
        self.assertEqual(session.run.call_count, 2)  # already opened: not written again


class ApiTests(unittest.TestCase):
    def test_validation(self):
        with self.assertRaises(ValidationError):
            api.CapsuleIn(recordId="r", question="q", days=7)
        with self.assertRaises(ValidationError):
            api.RateIn(rating="great")
        self.assertEqual(api.CapsuleIn(recordId="r", question="q").days, 30)

    def test_errors(self):
        with patch.object(caps, "bury", return_value=None), self.assertRaises(HTTPException) as e:
            api.bury(api.CapsuleIn(recordId="r", question="q"), "p")
        self.assertEqual(e.exception.status_code, 404)
        with patch.object(caps, "open_capsule", return_value="early"), self.assertRaises(HTTPException) as e:
            api.open_capsule("c", api.OpenIn(), "p")
        self.assertEqual(e.exception.status_code, 409)
        with patch.object(caps, "rate", return_value=None), self.assertRaises(HTTPException) as e:
            api.rate_capsule("c", api.RateIn(rating="same"), "p")
        self.assertEqual(e.exception.status_code, 404)
        with patch.object(caps, "delete", return_value=False), self.assertRaises(HTTPException):
            api.delete_capsule("c", "p")


if __name__ == "__main__":
    unittest.main()
