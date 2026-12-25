import json
import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app.api import radio as api
from app.services import radio_service as rs
from app.services.ai_service import AIServiceError

SEGMENT = {"recap": ["규제는 과적합을 막아요.", "L1은 일부 가중치를 0으로 만들어요."], "question": "L2는 가중치를 어떻게 바꿀까요?",
           "answer": "모든 가중치를 고르게 작게 만들어요."}
ROW = {"id": "r1", "title": "규제", "summary": "", "content": "<p>규제는 <b>과적합</b>을 막는다.</p>", "cached": None, "key": None,
       "planet": "머신러닝", "language": "ko", "moon": "규제"}


def session_with(row):
    session = MagicMock()
    session.run.return_value.single.return_value = row
    client = MagicMock()
    client.get_session.return_value.__enter__.return_value = session
    return client, session


class CleanTests(unittest.TestCase):
    def test_keeps_a_readable_segment(self):
        out = rs.clean_segment({**SEGMENT, "recap": ["**규제**는   과적합을 막아요.", "", "| 표 |"]})
        self.assertEqual(out["recap"], ["규제 는 과적합을 막아요.", "표"])

    def test_rejects_missing_parts(self):
        self.assertIsNone(rs.clean_segment({**SEGMENT, "question": ""}))
        self.assertIsNone(rs.clean_segment({**SEGMENT, "recap": []}))
        self.assertIsNone(rs.clean_segment("x"))


class SegmentTests(unittest.TestCase):
    def test_writes_once_and_keeps_it_on_the_note(self):
        client, session = session_with(ROW)
        with patch.object(rs, "neo4j_client", client), patch.object(rs, "_json_reply", return_value=SEGMENT) as reply:
            out = rs.segment("p", "r1")
        self.assertEqual(out["question"], SEGMENT["question"])
        self.assertEqual(reply.call_count, 1)
        saved = session.run.call_args_list[-1].kwargs
        self.assertEqual(json.loads(saved["json"])["answer"], SEGMENT["answer"])

        text = rs._plain_text(f"{ROW['summary']}\n{ROW['content']}").strip()
        kept = {**ROW, "cached": saved["json"], "key": rs.text_key(f"{ROW['title']}\n{text}")}
        client, _ = session_with(kept)
        with patch.object(rs, "neo4j_client", client), patch.object(rs, "_json_reply") as reply:
            self.assertEqual(rs.segment("p", "r1")["recap"], SEGMENT["recap"])
        reply.assert_not_called()

    def test_a_changed_note_gets_a_new_segment(self):
        client, _ = session_with({**ROW, "cached": json.dumps(SEGMENT), "key": "old"})
        with patch.object(rs, "neo4j_client", client), patch.object(rs, "_json_reply", return_value=SEGMENT) as reply:
            rs.segment("p", "r1")
        self.assertEqual(reply.call_count, 1)

    def test_missing_note(self):
        client, _ = session_with(None)
        with patch.object(rs, "neo4j_client", client):
            self.assertIsNone(rs.segment("p", "nope"))

    def test_foreign_language_rule(self):
        with patch.object(rs, "_json_reply", return_value=SEGMENT) as reply:
            rs.write_segment({**ROW, "language": "en"}, "text")
        self.assertIn(rs.language_name("en"), reply.call_args[0][0][1]["content"])


class ApiTests(unittest.TestCase):
    @patch.object(rs, "segment", return_value=None)
    def test_missing_is_404(self, _seg):
        with self.assertRaises(HTTPException) as ctx:
            api.segment(api.SegmentIn(recordId="x"), "p")
        self.assertEqual(ctx.exception.status_code, 404)

    @patch.object(rs, "segment", side_effect=AIServiceError("꺼짐", 503))
    def test_model_error_passes_status(self, _seg):
        with self.assertRaises(HTTPException) as ctx:
            api.segment(api.SegmentIn(recordId="x"), "p")
        self.assertEqual(ctx.exception.status_code, 503)


if __name__ == "__main__":
    unittest.main()
