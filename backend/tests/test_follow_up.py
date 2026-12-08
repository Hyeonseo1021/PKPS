import unittest
from unittest.mock import patch

from app.api import missions
from app.services.ai_service import evaluate_feynman_answer, generate_follow_up


class FollowUpTests(unittest.TestCase):
    def test_done_means_no_more_questions(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='[DONE]'):
            self.assertIsNone(generate_follow_up('t', 'c', 'q?', 'a'))

    def test_follow_up_keeps_only_the_question_sentence(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='좋은 설명이에요. 그럼 학습률이 너무 크면 어떻게 되나요?') as call:
            question = generate_follow_up('t', '<p>c</p>', 'q?', 'a', [{'question': 'q2?', 'answer': 'a2'}])
        self.assertEqual(question, '그럼 학습률이 너무 크면 어떻게 되나요?')
        conversation = call.call_args.args[0][1]['content']
        self.assertIn('외계인(꼬리 질문): q2?', conversation)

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
