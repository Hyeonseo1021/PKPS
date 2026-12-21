import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app.api import crew as api
from app.services import crew_service as cs
from app.services.ai_service import AIServiceError

RECORD = {"id": "r1", "title": "규제", "text": "L1은 가중치를 0으로 만들어 희소하게 한다. L2는 작게 만든다.", "moonId": "m1", "moon": "규제",
          "planetId": "p1", "planet": "머신러닝", "language": "ko"}


def s(text, wrong=False, fix="", why=""):
    return {"text": text, "wrong": wrong, "fix": fix, "why": why}


GOOD = {"sentences": [s("규제는 과적합을 막는다."), s("L1은 가중치 절댓값의 합을 더한다."),
                      s("L1은 가중치를 고르게 작게 만든다.", True, "L1은 일부 가중치를 0으로 만들어 희소하게 한다.", "고르게 작게 만드는 건 L2다."),
                      s("L2는 제곱의 합을 더한다."), s("람다가 크면 규제가 세진다.")]}


class CleanTests(unittest.TestCase):
    def test_keeps_a_usable_lesson(self):
        out = cs.clean_lesson(GOOD)
        self.assertEqual(len(out), 5)
        self.assertEqual(sum(x["wrong"] for x in out), 1)
        self.assertEqual(out[0]["fix"], "")

    def test_rejects_without_errors_or_too_short(self):
        self.assertIsNone(cs.clean_lesson({"sentences": [s("a"), s("b"), s("c"), s("d")]}))
        self.assertIsNone(cs.clean_lesson({"sentences": [s("a", True, "x"), s("b")]}))
        self.assertIsNone(cs.clean_lesson("nope"))

    def test_drops_a_third_error_and_errors_without_fix(self):
        data = [s("a", True, "A"), s("b", True, "B"), s("c", True, "C"), s("d", True, ""), s("e"), s("f"), s("g"), s("a")]
        out = cs.clean_lesson(data)
        self.assertEqual([x["text"] for x in out], ["a", "b", "e", "f", "g"])
        self.assertEqual(sum(x["wrong"] for x in out), 2)

    def test_caps_length(self):
        out = cs.clean_lesson([s("x", True, "y")] + [s(f"s{i}") for i in range(12)])
        self.assertEqual(len(out), cs.MAX_SENTENCES)


class ScoreTests(unittest.TestCase):
    SENT = cs.clean_lesson(GOOD)

    def test_pass(self):
        r = cs.score(self.SENT, {2: "fix"}, {2: "good"})
        self.assertEqual((r["caught"], r["errors"], r["falseAlarms"], r["passed"], r["points"]), (1, 1, 0, True, 3))

    def test_missed_or_bad_fix_or_many_false_alarms(self):
        self.assertFalse(cs.score(self.SENT, {}, {})["passed"])
        self.assertFalse(cs.score(self.SENT, {2: "x"}, {2: "no"})["passed"])
        self.assertFalse(cs.score(self.SENT, {0: "", 1: "", 2: "x"}, {2: "good"})["passed"])
        self.assertTrue(cs.score(self.SENT, {0: "", 2: "x"}, {2: "partly"})["passed"])


class FlowTests(unittest.TestCase):
    def setUp(self):
        cs._lessons.clear()

    @patch.object(cs, "confusions", return_value=[])
    @patch.object(cs, "load_record", return_value=RECORD)
    @patch.object(cs, "_json_reply")
    def test_start_hides_answers_and_grade_reveals(self, reply, _load, _conf):
        reply.return_value = GOOD
        lesson = cs.start("prof", "r1", None)
        self.assertEqual(lesson["errors"], 1)
        self.assertEqual(lesson["sentences"][2], "L1은 가중치를 고르게 작게 만든다.")
        self.assertNotIn("fix", str(lesson))
        self.assertIsNone(cs.grade("someone else", lesson["lessonId"], []))
        reply.return_value = {"results": [{"verdict": "good", "comment": "맞아요."}]}
        result = cs.grade("prof", lesson["lessonId"], [{"index": 2, "fix": "L1은 일부를 0으로 만든다"}, {"index": 9, "fix": ""}])
        self.assertTrue(result["passed"])
        self.assertEqual(result["sentences"][2]["verdict"], "good")
        self.assertEqual(result["sentences"][2]["why"], "고르게 작게 만드는 건 L2다.")
        self.assertIsNone(cs.grade("prof", lesson["lessonId"], []))

    @patch.object(cs, "confusions", return_value=[])
    @patch.object(cs, "load_record", return_value=RECORD)
    @patch.object(cs, "_json_reply")
    def test_empty_fix_is_no_and_judge_failure_is_unknown(self, reply, _load, _conf):
        reply.return_value = GOOD
        lesson = cs.start("prof", "r1", None)
        reply.side_effect = AIServiceError("down")
        result = cs.grade("prof", lesson["lessonId"], [{"index": 2, "fix": ""}])
        self.assertEqual(result["sentences"][2]["verdict"], "no")
        self.assertFalse(result["passed"])

    @patch.object(cs, "load_record", return_value=RECORD)
    @patch.object(cs, "confusions", return_value=[])
    @patch.object(cs, "_json_reply", return_value={"sentences": []})
    def test_model_failure_is_an_error(self, _reply, _conf, _load):
        with self.assertRaises(AIServiceError):
            cs.start("prof", "r1", None)

    def test_old_lessons_are_dropped(self):
        for i in range(cs.MAX_LESSONS + 5):
            cs._keep({"profileId": "p", "i": i})
        self.assertEqual(len(cs._lessons), cs.MAX_LESSONS)

    def test_pick_record_prefers_weak(self):
        class Sess:
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def run(self, *a, **k): return [{"id": "strong", "understanding": 100}, {"id": "weak", "understanding": 0}]
        with patch.object(cs.neo4j_client, "get_session", return_value=Sess()):
            self.assertEqual(cs.pick_record("p", "m", rand=lambda: 0.0), "strong")
            self.assertEqual(cs.pick_record("p", "m", rand=lambda: 0.99), "weak")
            # weights 1 and 5: weak gets 5/6 of the range
            self.assertEqual(cs.pick_record("p", "m", rand=lambda: 0.2), "weak")


class ApiTests(unittest.TestCase):
    def test_needs_record_or_moon(self):
        with self.assertRaises(ValueError):
            api.LessonIn()

    @patch.object(cs, "start", return_value=None)
    def test_missing_record_is_404(self, _start):
        with self.assertRaises(HTTPException) as ctx:
            api.start_lesson(api.LessonIn(moonId="m"), "p")
        self.assertEqual(ctx.exception.status_code, 404)

    @patch.object(cs, "start", side_effect=AIServiceError("모델 꺼짐", 503))
    def test_model_error_passes_status(self, _start):
        with self.assertRaises(HTTPException) as ctx:
            api.start_lesson(api.LessonIn(recordId="r"), "p")
        self.assertEqual(ctx.exception.status_code, 503)

    @patch.object(cs, "grade", return_value=None)
    def test_expired_lesson_is_404(self, _grade):
        with self.assertRaises(HTTPException):
            api.grade_lesson(api.GradeIn(lessonId="x", marks=[]), "p")


if __name__ == "__main__":
    unittest.main()
