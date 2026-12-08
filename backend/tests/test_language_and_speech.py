import sys
import unittest
from unittest.mock import patch

from app.api import missions
from app.services import speech_service
from app.services.ai_service import evaluate_feynman_answer, generate_feynman_question


class PlanetLanguageTests(unittest.TestCase):
    def test_korean_planet_keeps_korean_question_prompt(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='물은 어떻게 순환하나요?') as call:
            generate_feynman_question('Water cycle', 'source')
        self.assertIn('한국어 존댓말', call.call_args.args[0][0]['content'])

    def test_language_planet_asks_in_its_language(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='How does water move around the planet?') as call:
            question = generate_feynman_question('Water cycle', 'source', 'en')
        self.assertEqual(question, 'How does water move around the planet?')
        self.assertIn('English', call.call_args.args[0][0]['content'])

    def test_language_planet_feedback_asks_for_corrections(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='[SCORE: 4]\n[FEEDBACK: 좋습니다. 표현 교정: goed → went]') as call:
            result = evaluate_feynman_answer('topic', 'source', 'question', 'answer', 'en')
        self.assertEqual(result['score'], 4)
        self.assertIn('표현 교정', call.call_args.args[0][1]['content'])

    def test_unknown_language_falls_back_to_korean(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='질문인가요?') as call:
            generate_feynman_question('topic', 'source', 'xx')
        self.assertIn('한국어 존댓말', call.call_args.args[0][0]['content'])

    def test_daily_mission_uses_the_planet_language(self):
        record = {'id': 'r1', 'title': 'topic', 'content': 'source', 'planetLanguage': 'ja'}
        with patch.object(missions.neo4j_service, 'get_record_by_moon_id', return_value=record), \
             patch.object(missions, 'generate_feynman_question', return_value='質問ですか？') as generate:
            result = missions.get_daily_mission(moon_id='moon', record_id=None, x_profile_id='profile')
        self.assertEqual(generate.call_args.args[2], 'ja')
        self.assertEqual(result['language'], 'ja')


class BlankSheetRecordTests(unittest.TestCase):
    def test_blank_sheet_is_graded_against_the_card_that_was_shown(self):
        payload = missions.BlankSheetEvaluationRequest(moonId='moon', recordId='shown', userAnswer='answer')
        with patch.object(missions.neo4j_service, 'get_record_for_moon', return_value={'id': 'shown', 'title': 't', 'content': 'c'}) as lookup, \
             patch.object(missions.neo4j_service, 'get_record_by_moon_id') as newest, \
             patch.object(missions, 'evaluate_blank_sheet', return_value={'remembered': [], 'missed': []}):
            missions.evaluate_blank_sheet_mission(payload, x_profile_id='profile')
        lookup.assert_called_once_with('profile', 'moon', 'shown')
        newest.assert_not_called()


class SpeechServiceTests(unittest.TestCase):
    def test_missing_whisper_reports_install_step(self):
        with patch.object(speech_service, '_model', None), patch.dict(sys.modules, {'faster_whisper': None}):
            with self.assertRaises(speech_service.SpeechServiceError) as raised:
                speech_service.transcribe(b'audio', 'ko')
        self.assertEqual(raised.exception.status_code, 503)
        self.assertIn('requirements.txt', str(raised.exception))

    def test_transcription_joins_segments_and_reports_timing(self):
        class Segment:
            def __init__(self, start, end, text):
                self.start, self.end, self.text = start, end, text

        class Info:
            duration = 10.0

        class FakeModel:
            def transcribe(self, audio, **kwargs):
                self.kwargs = kwargs
                return iter([Segment(0.5, 3.0, ' Hello '), Segment(4.0, 6.5, 'world.')]), Info()

        model = FakeModel()
        with patch.object(speech_service, '_model', model), \
             patch.object(speech_service, '_decode_audio', return_value=[0.0] * 16000):
            result = speech_service.transcribe(b'audio', 'en')
        self.assertEqual(result['text'], 'Hello world.')
        self.assertEqual(result['speechDuration'], 5.0)
        self.assertEqual(model.kwargs['language'], 'en')
        self.assertIn('Um', model.kwargs['initial_prompt'])
        self.assertEqual(result['pauses'], 0)

    def test_long_silences_between_segments_are_counted(self):
        parts = [(0.0, 2.0, 'a'), (2.5, 4.0, 'b'), (6.0, 7.0, 'c'), (9.1, 9.5, 'd')]
        self.assertEqual(speech_service.count_pauses(parts), 2)


    def test_gpu_load_failure_falls_back_to_cpu(self):
        devices = []

        class FlakyModel:
            def __init__(self, name, device, compute_type):
                devices.append(device)
                if device != 'cpu':
                    raise RuntimeError('cublas64_12.dll not found')

        with patch.object(speech_service.settings, 'WHISPER_DEVICE', 'auto'), \
             self.assertLogs('uvicorn.error', level='ERROR'):
            model = speech_service._load_model(FlakyModel)
        self.assertIsInstance(model, FlakyModel)
        self.assertEqual(devices, ['auto', 'cpu'])


if __name__ == '__main__':
    unittest.main()
