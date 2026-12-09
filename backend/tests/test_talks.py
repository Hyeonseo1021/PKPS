import json
import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app.api import talks
from app.services import talk_ai
from app.services.ai_service import AIServiceError

REVIEW = {"score": 4, "summary": "핵심을 잘 짚었어요.", "strengths": ["예시"], "missing": ["교차 검증"], "mistakes": [],
          "structure": "도입이 짧았어요.", "qa": "답이 정확했어요.", "corrections": ["x → y"]}


class TalkAITests(unittest.TestCase):
    def test_outline_is_parsed_from_json(self):
        reply = '```json\n{"opening": "시작", "points": ["하나", "둘", "셋", ""], "closing": "끝"}\n```'
        with patch.object(talk_ai, '_call_lm_studio', return_value=reply) as call:
            outline = talk_ai.generate_outline('과적합', '자료', 3, 'beginner')
        self.assertEqual(outline, {"opening": "시작", "points": ["하나", "둘", "셋"], "closing": "끝"})
        self.assertIn('처음 접하는 사람', call.call_args.args[0][1]['content'])

    def test_outline_without_points_is_an_error(self):
        with patch.object(talk_ai, '_call_lm_studio', return_value='{"opening": "a"}'):
            with self.assertRaises(AIServiceError):
                talk_ai.generate_outline('t', 'm', 3, 'peer')

    def test_placeholder_items_mean_empty(self):
        reply = json.dumps({**REVIEW, "mistakes": ["없음"], "missing": ["None", "교차 검증"]})
        with patch.object(talk_ai, '_call_lm_studio', return_value=reply):
            review = talk_ai.evaluate_talk('t', 'm', '발표', [], 3, 170, 'peer')
        self.assertEqual(review['mistakes'], [])
        self.assertEqual(review['missing'], ['교차 검증'])

    def test_questions_are_capped(self):
        with patch.object(talk_ai, '_call_lm_studio', return_value='["왜요?", "어떻게요?", "또요?"]'):
            self.assertEqual(talk_ai.generate_questions('t', 'm', '발표', 'professor'), ['왜요?', '어떻게요?'])

    def test_review_needs_a_valid_score(self):
        with patch.object(talk_ai, '_call_lm_studio', return_value=json.dumps({**REVIEW, "score": 9})):
            with self.assertRaises(AIServiceError):
                talk_ai.evaluate_talk('t', 'm', '발표', [], 3, 170, 'peer')

    def test_corrections_only_for_foreign_language_planets(self):
        with patch.object(talk_ai, '_call_lm_studio', return_value=json.dumps(REVIEW)) as call:
            ko = talk_ai.evaluate_talk('t', 'm', '발표', [{'question': 'q', 'answer': 'a'}], 3, 200, 'peer')
            en = talk_ai.evaluate_talk('t', 'm', 'talk', [], 3, 200, 'peer', 'en')
        self.assertEqual(ko['corrections'], [])
        self.assertEqual(en['corrections'], ['x → y'])
        self.assertIn('질문: q', call.call_args_list[0].args[0][1]['content'])
        self.assertIn('3분 20초', call.call_args_list[0].args[0][1]['content'])


class TalkApiTests(unittest.TestCase):
    def _record(self, rid):
        return {"id": rid, "title": f"기록 {rid}", "content": "<p>내용</p>", "planetLanguage": "ko"}

    def test_evaluate_saves_talk_and_reviews_every_record(self):
        payload = talks.EvaluateRequest(recordIds=['a', 'b', 'a'], title='과적합', transcript='발표 내용',
                                        durationSeconds=185, qa=[{'question': 'q', 'answer': 'a'}])
        client = MagicMock()
        session = client.get_session.return_value.__enter__.return_value
        with patch.object(talks.practice_service, 'get_record', side_effect=lambda p, rid: self._record(rid)), \
             patch.object(talks.practice_service, 'apply_record_result') as apply, \
             patch.object(talks.practice_service, 'log_study') as log, \
             patch.object(talks, 'evaluate_talk', return_value=dict(REVIEW)) as review, \
             patch.object(talks, 'neo4j_client', client):
            result = talks.evaluate(payload, x_profile_id='p')
        self.assertEqual(result['score'], 4)
        self.assertEqual([c.args[1] for c in apply.call_args_list], ['a', 'b'])
        log.assert_called_once_with('p', items=1, correct=1, seconds=185)
        saved = session.run.call_args.kwargs['talk']
        self.assertEqual(saved['recordIds'], ['a', 'b'])
        self.assertEqual(json.loads(saved['qa']), [{'question': 'q', 'answer': 'a'}])
        self.assertIn('## 기록 a', review.call_args.args[1])

    def test_unknown_record_is_404(self):
        payload = talks.TalkRequest(recordIds=['x'], title='t')
        with patch.object(talks.practice_service, 'get_record', return_value=None):
            with self.assertRaises(HTTPException) as ctx:
                talks.outline(payload, x_profile_id='p')
        self.assertEqual(ctx.exception.status_code, 404)


if __name__ == '__main__':
    unittest.main()


class TalkDetailTests(unittest.TestCase):
    def test_detail_parses_saved_json_and_checks_the_profile(self):
        from unittest.mock import MagicMock
        session = MagicMock()
        session.run.return_value.single.return_value = {"t": {"id": "t1", "qa": '[{"question": "q", "answer": "a"}]', "review": '{"score": 4}'}}
        with patch.object(talks.neo4j_client, "get_session") as get_session:
            get_session.return_value.__enter__.return_value = session
            talk = talks.talk_detail("t1", x_profile_id="p")
        self.assertEqual(talk["qa"][0]["answer"], "a")
        self.assertEqual(talk["review"]["score"], 4)
        self.assertEqual(session.run.call_args.kwargs["profileId"], "p")
        session.run.return_value.single.return_value = None
        with patch.object(talks.neo4j_client, "get_session") as get_session:
            get_session.return_value.__enter__.return_value = session
            with self.assertRaises(talks.HTTPException):
                talks.talk_detail("missing", x_profile_id="p")
