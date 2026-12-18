import json
import unittest
from unittest.mock import MagicMock, patch

from app.services import expression_service as ex

FEEDBACK = (
    "핵심 개념을 잘 설명했어요. 다만 예시가 부족했어요.\n"
    "표현 교정:\n"
    "1. \"I am agree\" → \"I agree\"\n"
    "- He go to school -> He goes to school (3인칭 단수)\n"
    "• make a homework → do homework\n"
    "잘한 점도 있어요."
)


class ParseTests(unittest.TestCase):
    def test_lines_after_the_marker_are_read(self):
        self.assertEqual(ex.corrections_in_feedback(FEEDBACK), [
            {"wrong": "I am agree", "right": "I agree", "note": ""},
            {"wrong": "He go to school", "right": "He goes to school", "note": "3인칭 단수"},
            {"wrong": "make a homework", "right": "do homework", "note": ""},
        ])

    def test_no_marker_or_no_arrow_means_nothing(self):
        self.assertEqual(ex.corrections_in_feedback("좋아요. a → b"), [])
        self.assertEqual(ex.corrections_in_feedback("표현 교정: 고칠 것이 없어요. 'nuance'를 잘 썼어요."), [])
        self.assertEqual(ex.corrections_in_feedback(None), [])

    def test_one_line_with_several_corrections(self):
        found = ex.corrections_in_feedback("표현 교정: a lot of informations → a lot of information; more better → better")
        self.assertEqual([c["right"] for c in found], ["a lot of information", "better"])

    def test_same_text_on_both_sides_is_not_a_correction(self):
        self.assertIsNone(ex.parse_correction("Fine → fine"))
        self.assertIsNone(ex.parse_correction("→ only"))

    def test_quoted_expression_with_reason(self):
        self.assertEqual(ex.parse_correction("'discuss about' → 'discuss' - about를 쓰지 않아요"),
                         {"wrong": "discuss about", "right": "discuss", "note": "about를 쓰지 않아요"})


class GatherTests(unittest.TestCase):
    def test_newest_first_and_each_correction_once(self):
        calls = [
            {"id": "c1", "date": "2026-12-10T10:00:00", "feedback": "표현 교정:\nI am agree → I agree", "topic": "과적합"},
            {"id": "c2", "date": "2026-12-12T10:00:00", "feedback": "표현 교정:\ni am agree → I agree\nless people → fewer people", "topic": "정규화"},
        ]
        talks = [{"id": "t1", "date": "2026-12-11T10:00:00", "topic": "발표",
                  "review": json.dumps({"corrections": ["informations → information", "없음"]})}]
        items = ex.gather(calls, talks)
        self.assertEqual([(i["right"], i["source"], i["topic"]) for i in items], [
            ("I agree", "call", "정규화"),
            ("fewer people", "call", "정규화"),
            ("information", "talk", "발표"),
        ])
        self.assertEqual(len({i["id"] for i in items}), 3)

    def test_broken_talk_review_is_skipped(self):
        self.assertEqual(ex.gather([], [{"id": "t", "date": "", "review": "not json"}]), [])


class ExpressionsQueryTests(unittest.TestCase):
    def test_only_talks_about_this_planets_records(self):
        session = MagicMock()
        session.run.side_effect = [
            [{"id": "c1", "date": "2026-12-01", "feedback": "표현 교정:\na → b", "topic": "주제"}],
            [{"id": "r1"}],
            [{"id": "t1", "date": "2026-12-02", "topic": "이 행성", "review": json.dumps({"corrections": ["c → d"]}), "recordIds": ["r1"]},
             {"id": "t2", "date": "2026-12-03", "topic": "다른 행성", "review": json.dumps({"corrections": ["e → f"]}), "recordIds": ["x"]}],
        ]
        client = MagicMock()
        client.get_session.return_value.__enter__.return_value = session
        with patch.object(ex, "neo4j_client", client):
            items = ex.expressions("me", "planet")
        self.assertEqual([i["right"] for i in items], ["d", "b"])
        self.assertEqual(session.run.call_args_list[0].kwargs["planetId"], "planet")


if __name__ == "__main__":
    unittest.main()
