import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app.api import repair as api
from app.services import repair_service as rs
from app.services.ai_service import AIFormatError, AIServiceError

RECORD = {"id": "r1", "title": "규제", "text": "규제는 과적합을 막으려고 손실에 벌점을 더한다. L1은 일부 가중치를 0으로 만든다.",
          "moonId": "m1", "moon": "규제", "planetId": "p1", "planet": "머신러닝", "language": "ko", "terms": []}
CALL = {"report": "사진 분류 모델이 훈련 데이터에서는 99% 맞히는데 새로 모은 사진에서는 60%만 맞혀요.",
        "ask": "무엇이 문제이고 어떻게 고쳐야 하나요?", "answer": "과적합이므로 손실에 벌점을 더하는 규제를 쓴다.",
        "concept": "규제", "why": "노트의 규제와 과적합 내용."}


class WriteTests(unittest.TestCase):
    @patch.object(rs, "_json_reply", return_value=CALL)
    def test_writes_a_call(self, _reply):
        out = rs.write_call(RECORD)
        self.assertEqual(out["ask"], CALL["ask"])
        self.assertEqual(out["concept"], "규제")

    @patch.object(rs, "_json_reply", side_effect=[{**CALL, "report": "규제가 필요한 상황이에요. 정확도가 떨어져요."}, CALL])
    def test_asks_again_when_the_report_names_the_answer(self, reply):
        self.assertEqual(rs.write_call(RECORD)["report"], CALL["report"])
        self.assertEqual(reply.call_count, 2)

    @patch.object(rs, "_json_reply", return_value={**CALL, "report": "규 제가 필요해요."})
    def test_takes_a_give_away_on_the_second_try(self, reply):
        self.assertIn("규 제", rs.write_call(RECORD)["report"])

    @patch.object(rs, "_json_reply", return_value={"report": "", "ask": "x", "answer": "y"})
    def test_empty_parts_are_a_format_error(self, _reply):
        with self.assertRaises(AIFormatError):
            rs.write_call(RECORD)

    def test_asks_for_a_real_situation_of_the_subject(self):
        with patch.object(rs, "_json_reply", return_value=CALL) as reply:
            rs.write_call(RECORD)
        prompt = reply.call_args[0][0][1]["content"]
        self.assertIn("'머신러닝' 과목에서 실제로", prompt)
        self.assertIn("우주선, SF", prompt)

    def test_foreign_language_rule(self):
        with patch.object(rs, "_json_reply", return_value=CALL) as reply:
            rs.write_call({**RECORD, "language": "en"})
        self.assertIn(rs.language_name("en"), reply.call_args[0][0][1]["content"])


class FlowTests(unittest.TestCase):
    def setUp(self):
        rs._calls.clear()

    @patch.object(rs, "load_record", return_value=RECORD)
    @patch.object(rs, "_json_reply")
    def test_start_hides_the_answer_and_grade_reveals_it_once(self, reply, _load):
        reply.return_value = CALL
        call = rs.start("prof", "r1", None)
        self.assertNotIn("answer", call)
        self.assertNotIn("why", call)
        self.assertIsNone(rs.grade("someone else", call["callId"], "규제", False))
        reply.return_value = {"verdict": "good", "reason": "좋아요"}
        with patch.object(rs.achievement_service, "count", return_value={"repairs": 4}) as count:
            out = rs.grade("prof", call["callId"], "과적합이라 규제를 써요", True)
        count.assert_called_once_with("prof", "repairs")
        self.assertEqual((out["verdict"], out["passed"], out["score"], out["repairs"]), ("good", True, 4, 4))
        self.assertEqual(out["answer"], CALL["answer"])
        self.assertIsNone(rs.grade("prof", call["callId"], "again", False))

    @patch.object(rs, "pick_record", return_value="r1")
    @patch.object(rs, "load_record", return_value=RECORD)
    @patch.object(rs, "_json_reply", return_value=CALL)
    def test_moon_picks_a_record(self, _reply, load, pick):
        rs.start("prof", None, "m1")
        pick.assert_called_once_with("prof", "m1")
        load.assert_called_once_with("prof", "r1")

    @patch.object(rs, "load_record", return_value=None)
    def test_missing_record(self, _load):
        self.assertIsNone(rs.start("prof", "nope", None))

    def test_empty_answer_is_no_without_asking_the_model(self):
        call_id = rs._keep({"profileId": "p", "record": RECORD, **CALL})
        with patch.object(rs, "_json_reply") as reply, patch.object(rs.achievement_service, "count") as count:
            out = rs.grade("p", call_id, "  ", False)
        reply.assert_not_called()
        count.assert_not_called()
        self.assertEqual((out["verdict"], out["passed"], out["score"]), ("no", False, 2))

    def test_a_failed_grading_keeps_the_call(self):
        call_id = rs._keep({"profileId": "p", "record": RECORD, **CALL})
        with patch.object(rs, "_json_reply", side_effect=AIServiceError("꺼짐", 503)):
            with self.assertRaises(AIServiceError):
                rs.grade("p", call_id, "답", False)
        self.assertIn(call_id, rs._calls)

    def test_partly_counts_and_scores_3(self):
        call_id = rs._keep({"profileId": "p", "record": RECORD, **CALL})
        with patch.object(rs, "_json_reply", return_value={"verdict": "partly", "reason": "이유가 빠졌어요"}), \
                patch.object(rs.achievement_service, "count", return_value={"repairs": 1}):
            out = rs.grade("p", call_id, "규제", False)
        self.assertEqual((out["passed"], out["score"]), (True, 3))

    def test_old_calls_are_dropped(self):
        for i in range(rs.MAX_CALLS + 5):
            rs._keep({"profileId": "p", "i": i})
        self.assertEqual(len(rs._calls), rs.MAX_CALLS)


class ApiTests(unittest.TestCase):
    def test_needs_record_or_moon(self):
        with self.assertRaises(ValueError):
            api.CallIn()

    @patch.object(rs, "start", return_value=None)
    def test_missing_record_is_404(self, _start):
        with self.assertRaises(HTTPException) as ctx:
            api.start_call(api.CallIn(moonId="m"), "p")
        self.assertEqual(ctx.exception.status_code, 404)

    @patch.object(rs, "start", side_effect=AIServiceError("모델 꺼짐", 503))
    def test_model_error_passes_status(self, _start):
        with self.assertRaises(HTTPException) as ctx:
            api.start_call(api.CallIn(recordId="r"), "p")
        self.assertEqual(ctx.exception.status_code, 503)

    @patch.object(rs, "grade", return_value=None)
    def test_finished_call_is_404(self, _grade):
        with self.assertRaises(HTTPException) as ctx:
            api.grade_call(api.GradeIn(callId="x"), "p")
        self.assertEqual(ctx.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
