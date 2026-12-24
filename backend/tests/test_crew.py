import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app.api import crew as api
from app.services import crew_service as cs
from app.services.ai_service import AIServiceError

RECORD = {"id": "r1", "title": "역전파", "text": "출력에서 손실을 구하고 기울기를 앞쪽으로 전달한다.", "moonId": "m1", "moon": "신경망",
          "planetId": "p1", "planet": "머신러닝", "language": "ko", "terms": ["순전파", "손실", "체인 룰", "경사하강법"]}

SENTENCES = {"sentences": ["역전파는 가중치를 학습하는 방법이다.", "먼저 순전파로 출력을 계산한다.", "출력과 정답으로 손실을 구한다.",
                           "체인 룰로 기울기를 앞쪽으로 전달한다.", "경사하강법으로 가중치를 기울기 반대 방향으로 고친다."]}

first = lambda: 0.0


class CorruptTests(unittest.TestCase):
    def test_opposites_come_first(self):
        wrong, said, right = cs.corrupt("체인 룰로 기울기를 앞쪽으로 전달한다.", ["체인 룰", "손실"], first)
        self.assertEqual((wrong, said, right), ("체인 룰로 기울기를 뒤쪽으로 전달한다.", "뒤쪽", "앞쪽"))
        self.assertEqual(cs.corrupt("가중치를 기울기 반대 방향으로 고친다.", [], first)[0], "가중치를 기울기 같은 방향으로 고친다.")

    def test_key_terms_swap_when_no_opposite(self):
        wrong, said, right = cs.corrupt("손실을 구한다.", ["손실", "체인 룰"], first)
        self.assertEqual((wrong, said, right), ("체인 룰을 구한다.", "체인 룰", "손실"))
        self.assertIsNone(cs.corrupt("그냥 문장이다.", ["손실"], first))

    def test_skips_a_swap_that_repeats_a_word(self):
        out = cs.corrupt("입력을 넣어 순전파로 출력을 계산한다.", [], first)
        self.assertNotIn("출력을 넣어", out[0])

    def test_english(self):
        self.assertEqual(cs.corrupt("The loss goes backward.", [], first)[0], "The loss goes forward.")

    def test_lesson_never_changes_the_first_sentence(self):
        lesson = cs.build_lesson(SENTENCES["sentences"], RECORD["terms"], first)
        self.assertFalse(lesson[0]["wrong"])
        wrong = [x for x in lesson if x["wrong"]]
        self.assertIn(len(wrong), (1, 2))
        for item in wrong:
            self.assertNotEqual(item["text"], item["fix"])
            self.assertIn(item["fix"], SENTENCES["sentences"])
        self.assertIsNone(cs.build_lesson(["첫 문장", "그냥 문장", "또 문장", "끝 문장"], [], first))

    def test_why_particles(self):
        self.assertEqual(cs.why_text("뒤쪽", "앞쪽"), "'뒤쪽'이 아니라 '앞쪽'이에요.")
        self.assertEqual(cs.why_text("과소적합", "과적합"), "'과소적합'이 아니라 '과적합'이에요.")
        self.assertEqual(cs.why_text("나중에", "먼저"), "'나중에'가 아니라 '먼저'예요.")

    def test_clean_sentences(self):
        self.assertEqual(len(cs.clean_sentences(SENTENCES)), 5)
        self.assertIsNone(cs.clean_sentences({"sentences": ["a", "b", "a"]}))
        self.assertEqual(len(cs.clean_sentences([str(i) * 3 for i in range(12)])), cs.MAX_SENTENCES)
        self.assertIsNone(cs.clean_sentences("nope"))

    def test_key_terms_from_bold(self):
        self.assertEqual(cs.key_terms("<p><b>순전파</b>와 <strong>체인 룰</strong>, <b>x</b> <b>순전파</b></p>"), ["순전파", "체인 룰"])


class ModelFallbackTests(unittest.TestCase):
    @patch.object(cs, "_json_reply", return_value={"wrong": "L1은 가중치를 고르게 작게 만든다.", "why": "그건 L2"})
    def test_real_change_is_kept(self, _reply):
        self.assertEqual(cs.corrupt_with_model("L1은 가중치를 0으로 만든다.", "note", "ko"), ("L1은 가중치를 고르게 작게 만든다.", "그건 L2"))

    @patch.object(cs, "_json_reply", return_value={"wrong": "L1은 가중치를 0으로 만든다", "why": ""})
    def test_same_words_are_refused(self, _reply):
        self.assertIsNone(cs.corrupt_with_model("L1은 가중치를 0으로 만든다.", "note", "ko"))

    @patch.object(cs, "_json_reply", side_effect=[{"sentences": ["첫 문장이다.", "둘째 문장이다.", "셋째 문장이다.", "넷째 긴 문장이다."]},
                                                   {"wrong": "넷째 짧은 문장이다.", "why": "길다"}])
    def test_write_lesson_falls_back_to_the_model(self, _reply):
        lesson = cs.write_lesson({**RECORD, "terms": []}, [])
        self.assertEqual([x["wrong"] for x in lesson], [False, False, False, True])
        self.assertEqual(lesson[3]["fix"], "넷째 긴 문장이다.")


class ScoreTests(unittest.TestCase):
    SENT = [{"text": t, "wrong": i == 2, "fix": "f" if i == 2 else "", "why": ""} for i, t in enumerate("abcde")]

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
        reply.return_value = SENTENCES
        lesson = cs.start("prof", "r1", None)
        self.assertIn(lesson["errors"], (1, 2))
        self.assertNotIn("fix", str(lesson))
        stored = cs._lessons[lesson["lessonId"]]["sentences"]
        wrong_at = next(i for i, x in enumerate(stored) if x["wrong"])
        self.assertIsNone(cs.grade("someone else", lesson["lessonId"], []))
        reply.return_value = {"results": [{"verdict": "good", "comment": "맞아요."}] * 2}
        with patch.object(cs.achievement_service, "count", return_value={"crewPoints": 9}):
            result = cs.grade("prof", lesson["lessonId"], [{"index": i, "fix": "고침"} for i, x in enumerate(stored) if x["wrong"]] + [{"index": 99, "fix": ""}])
        self.assertTrue(result["passed"])
        self.assertEqual(result["crewPoints"], 9)
        self.assertEqual(result["sentences"][wrong_at]["fix"], SENTENCES["sentences"][wrong_at])
        self.assertIsNone(cs.grade("prof", lesson["lessonId"], []))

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
