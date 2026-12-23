import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app.api import alignment as api
from app.services import alignment_service as al
from app.services.ai_service import AIServiceError


def client_with(rows):
    session = MagicMock()
    session.run.return_value = rows
    client = MagicMock()
    client.get_session.return_value.__enter__.return_value = session
    return client


PLANETS = [{"id": "a", "name": "통계"}, {"id": "b", "name": "머신러닝"}]


class BridgeTests(unittest.TestCase):
    def test_shared_and_linked(self):
        self.assertEqual(al.bridge_text({"name": "분산", "description": ""}, None, None), "두 과목이 모두 '분산' 개념을 쓴다")
        text = al.bridge_text({"name": "분산", "description": "퍼진 정도"}, {"name": "과적합"}, "related")
        self.assertIn("'분산'(퍼진 정도)", text)
        self.assertIn("밀접하게 관련", text)


class QuestionTests(unittest.TestCase):
    @patch.object(al, "_json_reply", return_value={"question": " 분산이  크면? ", "answer": "과적합 위험", "hint": "편향-분산"})
    def test_question(self, reply):
        with patch.object(al, "neo4j_client", client_with(PLANETS)):
            out = al.question("p", "a", "b", {"name": "분산"}, None, None)
        self.assertEqual(out["question"], "분산이 크면?")
        self.assertEqual(out["planets"], ["통계", "머신러닝"])
        prompt = reply.call_args.args[0][1]["content"]
        self.assertIn("과목 A: 통계", prompt)

    def test_unknown_or_same_planet(self):
        with patch.object(al, "neo4j_client", client_with(PLANETS[:1])):
            self.assertIsNone(al.question("p", "a", "b", {"name": "x"}, None, None))
        with patch.object(al, "neo4j_client", client_with(PLANETS)):
            self.assertIsNone(al.question("p", "a", "a", {"name": "x"}, None, None))

    @patch.object(al, "_json_reply", return_value={"question": "", "answer": ""})
    def test_bad_shape_is_an_error(self, _reply):
        with patch.object(al, "neo4j_client", client_with(PLANETS)), self.assertRaises(AIServiceError):
            al.question("p", "a", "b", {"name": "x"}, None, None)


class ApiTests(unittest.TestCase):
    def test_errors(self):
        payload = api.QuestionIn(planetA="a", planetB="b", conceptA=api.ConceptRef(name="x"))
        with patch.object(al, "question", return_value=None), self.assertRaises(HTTPException) as e:
            api.make_question(payload, "p")
        self.assertEqual(e.exception.status_code, 404)
        with patch.object(al, "question", side_effect=AIServiceError("off", 503)), self.assertRaises(HTTPException) as e:
            api.make_question(payload, "p")
        self.assertEqual(e.exception.status_code, 503)

    @patch.object(al, "_json_reply", return_value={"verdict": "partly", "reason": "한쪽만 말했어요"})
    def test_grade_counts_partly_as_right(self, reply):
        out = api.grade(api.GradeIn(question="q", expected="e", given="good enough answer"), "p")
        self.assertEqual((out["correct"], out["verdict"]), (True, "partly"))
        reply.return_value = {"verdict": "no", "reason": "틀림"}
        self.assertFalse(al.grade("q", "e", "a wrong answer here")["correct"])

    @patch.object(al, "_json_reply")
    def test_grade_empty_answer_skips_the_model(self, reply):
        self.assertEqual(al.grade("q", "e", "  ")["verdict"], "no")
        reply.assert_not_called()

    @patch.object(al, "_json_reply", return_value={"verdict": "maybe"})
    def test_grade_bad_verdict_is_an_error(self, _reply):
        with self.assertRaises(al.AIFormatError):
            al.grade("q", "e", "some answer text")


if __name__ == "__main__":
    unittest.main()
