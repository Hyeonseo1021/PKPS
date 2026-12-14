import json
import unittest
from unittest.mock import patch

from app.api import missions
from app.services.ai_service import evaluate_feynman_answer, generate_follow_up


class FollowUpTests(unittest.TestCase):
    def test_nothing_missing_means_no_more_questions(self):
        reply = json.dumps({'covered': ['정의'], 'missing': [], 'question': ''})
        with patch('app.services.ai_service._call_lm_studio', return_value=reply):
            self.assertIsNone(generate_follow_up('t', 'c', 'q?', 'a'))

    def test_follow_up_keeps_only_the_question_sentence(self):
        reply = json.dumps({'covered': ['정의'], 'missing': ['학습률'], 'question': '좋은 설명이에요. 그럼 학습률이 너무 크면 어떻게 되나요?'})
        with patch('app.services.ai_service._call_lm_studio', return_value=reply) as call:
            question = generate_follow_up('t', '<p>c</p>', 'q?', 'a', [{'question': 'q2?', 'answer': 'a2'}])
        self.assertEqual(question, '그럼 학습률이 너무 크면 어떻게 되나요?')
        conversation = call.call_args.args[0][1]['content']
        self.assertIn('외계인(꼬리 질문): q2?', conversation)
        self.assertIn('covered', call.call_args.args[0][0]['content'])

    def test_a_question_already_asked_ends_the_follow_ups(self):
        reply = json.dumps({'covered': [], 'missing': ['과적합'], 'question': '과적합을 막는 방법은 무엇인가요?'})
        with patch('app.services.ai_service._call_lm_studio', return_value=reply):
            self.assertIsNone(generate_follow_up('t', 'c', '과적합이 뭔가요?', 'a',
                                                 [{'question': '과적합을 막는 방법이 무엇인가요?', 'answer': '드롭아웃'}]))

    def test_a_different_question_is_kept(self):
        reply = json.dumps({'covered': ['드롭아웃'], 'missing': ['교차 검증'], 'question': '교차 검증은 어떻게 도움이 되나요?'})
        with patch('app.services.ai_service._call_lm_studio', return_value=reply):
            self.assertEqual(generate_follow_up('t', 'c', '과적합이 뭔가요?', 'a',
                                                [{'question': '과적합을 막는 방법이 무엇인가요?', 'answer': '드롭아웃'}]),
                             '교차 검증은 어떻게 도움이 되나요?')

    def test_a_reply_that_is_not_json_ends_the_follow_ups(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='음... 좋아요?') as call:
            self.assertIsNone(generate_follow_up('t', 'c', 'q?', 'a'))
        self.assertEqual(call.call_count, 2)

    def test_api_stops_after_two_follow_ups_without_asking_ai(self):
        payload = missions.MissionEvaluationRequest(
            moonId='m', recordId='r', question='q', userAnswer='a',
            followUps=[{'question': 'q1', 'answer': 'a1'}, {'question': 'q2', 'answer': 'a2'}],
        )
        with patch.object(missions, 'generate_follow_up') as generate:
            self.assertEqual(missions.follow_up(payload, x_profile_id='p'), {'followUp': None})
        generate.assert_not_called()

    def test_grading_sees_the_whole_call(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='[SCORE: 4]\n[FEEDBACK: 좋아요]') as call:
            evaluate_feynman_answer('t', 'c', 'q?', 'a', follow_ups=[{'question': 'why?', 'answer': 'because'}])
        prompt = call.call_args.args[0][1]['content']
        self.assertIn('외계인(꼬리 질문): why?', prompt)
        self.assertIn('지구인: because', prompt)

    def test_log_keeps_follow_up_answers(self):
        payload = missions.MissionEvaluationRequest(moonId='m', recordId='r', question='q', userAnswer='a',
                                                    followUps=[{'question': 'why?', 'answer': 'because'}])
        with patch.object(missions.neo4j_service, 'get_record_for_moon', return_value={'id': 'r', 'title': 't', 'content': 'c'}), \
             patch.object(missions, 'evaluate_feynman_answer', return_value={'score': 4, 'feedback': 'f'}), \
             patch.object(missions.neo4j_service, 'create_encounter_log_and_update_srs', return_value={'id': 'log'}) as create_log, \
             patch.object(missions.practice_service, 'log_study'):
            missions.evaluate_mission(payload, x_profile_id='p')
        self.assertEqual(create_log.call_args.kwargs['user_answer'], 'a\n\n[꼬리 질문] why?\nbecause')


if __name__ == '__main__':
    unittest.main()
