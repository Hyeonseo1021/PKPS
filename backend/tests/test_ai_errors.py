import unittest
import unittest.mock
from unittest.mock import patch

import requests
from pydantic import ValidationError

from app.api import missions, records
from app.services.ai_service import AIServiceError, _call_lm_studio, evaluate_blank_sheet, evaluate_feynman_answer, generate_feynman_question, ingest_paper_text


class AIErrorTests(unittest.TestCase):
    def test_connection_failure_is_not_returned_as_ai_content(self):
        with patch('app.services.ai_service.requests.post', side_effect=requests.ConnectionError('offline')):
            with self.assertRaises(AIServiceError) as raised:
                _call_lm_studio([])
        self.assertEqual(raised.exception.status_code, 503)

    def test_slow_model_is_reported_as_timeout(self):
        with patch('app.services.ai_service.requests.post', side_effect=requests.Timeout('slow')):
            with self.assertRaises(AIServiceError) as raised:
                _call_lm_studio([])
        self.assertEqual(raised.exception.status_code, 504)
        self.assertIn('응답이 너무 오래', str(raised.exception))

    def test_empty_ai_response_is_rejected(self):
        with patch('app.services.ai_service.requests.post') as post:
            post.return_value.json.return_value = {'choices': [{'message': {'content': '  '}}]}
            with self.assertRaises(AIServiceError):
                _call_lm_studio([])

    def test_truncated_ai_response_is_rejected(self):
        with patch('app.services.ai_service.requests.post') as post:
            post.return_value.json.return_value = {
                'choices': [{'message': {'content': '미완성 질문'}, 'finish_reason': 'length'}]
            }
            with self.assertRaisesRegex(AIServiceError, '중간에서 끊겼습니다'):
                _call_lm_studio([])

    def test_incomplete_question_is_rejected(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='물 순환에 대한 지식을 면밀'):
            with self.assertRaisesRegex(AIServiceError, '질문이 문장 중간에서 끊겼습니다'):
                generate_feynman_question('Water cycle', 'source')

    def test_complete_question_is_accepted(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='물은 어떻게 순환하나요?'):
            self.assertEqual(generate_feynman_question('Water cycle', 'source'), '물은 어떻게 순환하나요?')

    def test_malformed_evaluation_is_rejected(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='평가할 수 없습니다'):
            with self.assertRaises(AIServiceError):
                evaluate_feynman_answer('topic', 'source', 'question', 'answer')

    def test_valid_evaluation_keeps_the_model_score(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='[SCORE: 4]\n[FEEDBACK: 핵심을 잘 설명했습니다.]'):
            result = evaluate_feynman_answer('topic', 'source', 'question', 'answer')
        self.assertEqual(result, {'score': 4, 'feedback': '핵심을 잘 설명했습니다.'})

    def test_malformed_blank_sheet_is_rejected(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='{"remembered": "wrong", "missed": []}'):
            with self.assertRaises(AIServiceError):
                evaluate_blank_sheet('topic', 'source', 'answer')

    def test_malformed_paper_cards_are_rejected(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='[{"title":"Good","summary":"Good","content":"Good"}, {"title":"","summary":"Bad","content":"Bad"}]'):
            with self.assertRaises(AIServiceError):
                ingest_paper_text('paper')

    def test_valid_paper_cards_are_returned(self):
        raw = '[{"title":"Title","summary":"Summary","content":"Content"}]'
        with patch('app.services.ai_service._call_lm_studio', return_value=raw):
            result = ingest_paper_text('paper')
        self.assertEqual(result[0]['title'], 'Title')

    def test_ai_failure_does_not_create_encounter_log(self):
        payload = missions.MissionEvaluationRequest(moonId='moon', question='question', userAnswer='answer')
        with patch.object(missions.neo4j_service, 'get_record_by_moon_id', return_value={'id': 'record', 'title': 'topic', 'content': 'source'}), \
             patch.object(missions, 'evaluate_feynman_answer', side_effect=AIServiceError('invalid')), \
             patch.object(missions.neo4j_service, 'create_encounter_log_and_update_srs') as create_log:
            with self.assertRaises(AIServiceError):
                missions.evaluate_mission(payload, x_profile_id='profile')
            create_log.assert_not_called()

    def test_evaluation_uses_requested_record_and_checks_ownership(self):
        payload = missions.MissionEvaluationRequest(recordId='target', moonId='moon', question='question', userAnswer='answer')
        with patch.object(missions.neo4j_service, 'get_record_for_moon', return_value={'id': 'target', 'title': 'topic', 'content': 'source'}) as lookup, \
             patch.object(missions, 'evaluate_feynman_answer', return_value={'score': 4, 'feedback': 'good'}), \
             patch.object(missions.neo4j_service, 'create_encounter_log_and_update_srs', return_value={'id': 'log'}) as create_log, \
             patch.object(missions.practice_service, 'log_study') as log_study:
            missions.evaluate_mission(payload, x_profile_id='profile')
            log_study.assert_called_once_with('profile', items=1, correct=1)
            lookup.assert_called_once_with('profile', 'moon', 'target')
            self.assertEqual(create_log.call_args.kwargs['record_id'], 'target')

        with patch.object(missions.neo4j_service, 'get_record_for_moon', return_value=None), \
             patch.object(missions, 'evaluate_feynman_answer') as evaluate, \
             patch.object(missions.neo4j_service, 'create_encounter_log_and_update_srs') as create_log:
            with self.assertRaises(missions.HTTPException) as raised:
                missions.evaluate_mission(payload, x_profile_id='profile')
            self.assertEqual(raised.exception.status_code, 404)
            evaluate.assert_not_called()
            create_log.assert_not_called()

    def test_ai_failure_does_not_save_paper_cards(self):
        with patch.object(records.neo4j_service, 'moon_exists', return_value=True), \
             patch.object(records, 'ingest_paper_text', side_effect=AIServiceError('invalid')), \
             patch.object(records.neo4j_service, 'create_record') as create_record:
            with self.assertRaises(AIServiceError):
                records.ingest_paper('moon', records.IngestRequest(text='paper'), x_profile_id='profile')
            create_record.assert_not_called()

    def test_invalid_card_is_rejected_before_any_database_write(self):
        ai_records = [
            {'title': 'Valid', 'summary': 'Summary', 'content': 'Content'},
            {'title': '', 'summary': 'Summary', 'content': 'Content'},
        ]
        with patch.object(records.neo4j_service, 'create_record') as create_record:
            with self.assertRaises(ValidationError):
                records.save_ingested_records('profile', 'moon', ai_records, 'PDF Ingest')
            create_record.assert_not_called()

if __name__ == '__main__':
    unittest.main()


class AIFormatRetryTests(unittest.TestCase):
    def test_a_bad_shape_is_asked_once_more(self):
        replies = ['형식 없음', '[SCORE: 3]\n[FEEDBACK: 괜찮아요]']
        with patch('app.services.ai_service._call_lm_studio', side_effect=replies) as call:
            result = evaluate_feynman_answer('topic', 'source', 'question', 'answer')
        self.assertEqual((result['score'], call.call_count), (3, 2))

    def test_connection_failures_are_not_retried(self):
        with patch('app.services.ai_service._call_lm_studio', side_effect=AIServiceError('offline', 503)) as call:
            with self.assertRaises(AIServiceError):
                evaluate_feynman_answer('topic', 'source', 'question', 'answer')
        self.assertEqual(call.call_count, 1)

    def test_grading_uses_a_low_temperature(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='[SCORE: 4]\n[FEEDBACK: 좋아요]') as call:
            evaluate_feynman_answer('topic', 'source', 'question', 'answer')
        self.assertLessEqual(call.call_args.args[1], 0.2)

    def test_brackets_inside_feedback_are_kept(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='[SCORE: 4]\n[FEEDBACK: [정의] 부분이 좋아요]'):
            result = evaluate_feynman_answer('topic', 'source', 'question', 'answer')
        self.assertEqual(result['feedback'], '[정의] 부분이 좋아요')

    def test_blank_sheet_reads_json_inside_a_code_fence(self):
        raw = '```json\n{"remembered": ["a"], "missed": ["b"]}\n```'
        with patch('app.services.ai_service._call_lm_studio', return_value=raw):
            self.assertEqual(evaluate_blank_sheet('t', 's', 'a'), {'remembered': ['a'], 'missed': ['b']})

    def test_extra_paper_cards_are_dropped_not_fatal(self):
        card = {'title': 'T', 'summary': 'S', 'content': 'C'}
        import json
        with patch('app.services.ai_service._call_lm_studio', return_value=json.dumps({'cards': [card] * 4})):
            self.assertEqual(len(ingest_paper_text('paper')), 3)

    def test_structured_output_is_requested_and_dropped_when_refused(self):
        ok = {'choices': [{'message': {'content': '{"a": 1}'}}]}
        with patch('app.services.ai_service.requests.post') as post:
            refused, accepted = unittest.mock.MagicMock(status_code=400), unittest.mock.MagicMock(status_code=200)
            accepted.json.return_value = ok
            post.side_effect = [refused, accepted]
            _call_lm_studio([], 0.1, {'type': 'object'})
        first, second = (c.kwargs['json'] for c in post.call_args_list)
        self.assertEqual(first['response_format']['type'], 'json_schema')
        self.assertNotIn('response_format', second)


class ClaudeProviderTests(unittest.TestCase):
    def setUp(self):
        from app.services import ai_service
        self.settings = ai_service.settings

    def test_claude_is_used_when_chosen_and_system_text_moves_to_system(self):
        reply = unittest.mock.MagicMock(status_code=200)
        reply.json.return_value = {'content': [{'type': 'text', 'text': '좋아요?'}], 'stop_reason': 'end_turn'}
        with patch.object(self.settings, 'LLM_PROVIDER', 'claude'), patch.object(self.settings, 'ANTHROPIC_API_KEY', 'k'), \
             patch('app.services.ai_service.requests.post', return_value=reply) as post:
            text = _call_lm_studio([{'role': 'system', 'content': 'S'}, {'role': 'user', 'content': 'U'}], 0.7)
        self.assertEqual(text, '좋아요?')
        body = post.call_args.kwargs['json']
        self.assertEqual((body['system'], body['messages']), ('S', [{'role': 'user', 'content': 'U'}]))
        self.assertEqual(post.call_args.kwargs['headers']['x-api-key'], 'k')

    def test_grading_alone_can_go_to_claude(self):
        from app.services.ai_service import provider_for
        with patch.object(self.settings, 'LLM_PROVIDER', 'lmstudio'), patch.object(self.settings, 'LLM_GRADING_PROVIDER', 'claude'):
            self.assertEqual((provider_for(0.1), provider_for(0.7)), ('claude', 'lmstudio'))

    def test_missing_key_and_bad_key_are_explained(self):
        with patch.object(self.settings, 'LLM_PROVIDER', 'claude'), patch.object(self.settings, 'ANTHROPIC_API_KEY', ''):
            with self.assertRaisesRegex(AIServiceError, 'ANTHROPIC_API_KEY'):
                _call_lm_studio([{'role': 'user', 'content': 'U'}])
        with patch.object(self.settings, 'LLM_PROVIDER', 'claude'), patch.object(self.settings, 'ANTHROPIC_API_KEY', 'bad'), \
             patch('app.services.ai_service.requests.post', return_value=unittest.mock.MagicMock(status_code=401)):
            with self.assertRaisesRegex(AIServiceError, '키가 올바르지'):
                _call_lm_studio([{'role': 'user', 'content': 'U'}])
