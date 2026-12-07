import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app.api import practice, terms
from app.services import ai_service
from app.services.ai_service import AIServiceError, extract_terms, generate_feynman_question, generate_quiz_questions
from app.services.srs import GRADE_SCORES, next_review


class SrsTests(unittest.TestCase):
    def test_forgetting_resets_and_remembering_grows(self):
        self.assertEqual(next_review(3, 15, 2.5, 1)["interval"], 1)
        first = next_review(0, 1, 2.5, 4)
        second = next_review(first["reviewStage"], first["interval"], first["easeFactor"], 4)
        third = next_review(second["reviewStage"], second["interval"], second["easeFactor"], 4)
        self.assertEqual([first["interval"], second["interval"]], [1, 6])
        self.assertGreater(third["interval"], 6)

    def test_flashcard_grades_cover_the_scale(self):
        self.assertEqual(sorted(GRADE_SCORES.values()), [1, 3, 4, 5])


    def test_due_date_uses_the_local_calendar_day(self):
        from datetime import datetime, timedelta, timezone
        seoul = timezone(timedelta(hours=9))
        # 08:00 in Seoul on Dec 5 is still Dec 4 in UTC; tomorrow must be Dec 6.
        morning = datetime(2026, 12, 5, 8, 0, tzinfo=seoul).astimezone(timezone.utc)
        self.assertEqual(next_review(0, 1, 2.5, 4, now=morning, tz=seoul)['nextReviewDate'], '2026-12-06')


class AiParsingTests(unittest.TestCase):
    def test_prompts_get_plain_text_without_images(self):
        html = '<p>A &amp; B</p><img src="data:image/png;base64,AAAA"><p>data:image/png;base64,QUJD</p>'
        self.assertEqual(ai_service._plain_text(html), 'A & B')

    def test_question_prompt_does_not_contain_html(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='무엇인가요?') as call:
            generate_feynman_question('t', '<p><b>핵심</b> 내용</p><img src="data:image/png;base64,AAAA">')
        prompt = call.call_args.args[0][1]['content']
        self.assertIn('핵심 내용', prompt)
        self.assertNotIn('<', prompt)
        self.assertNotIn('base64', prompt)

    def test_json_inside_code_fence_is_read(self):
        self.assertEqual(ai_service._extract_json('여기요\n```json\n[{"a": 1}]\n```'), [{"a": 1}])

    def test_quiz_keeps_only_valid_questions(self):
        raw = '''[
          {"type": "choice", "question": "Q1", "choices": ["a", "b", "c"], "answer": "b", "explanation": "e"},
          {"type": "choice", "question": "Q2", "choices": ["a", "b"], "answer": "z"},
          {"type": "short", "question": "Q3", "answer": "ans"},
          {"type": "essay", "question": "Q4", "answer": "x"}
        ]'''
        with patch('app.services.ai_service._call_lm_studio', return_value=raw):
            questions = generate_quiz_questions('t', 'c')
        self.assertEqual([q['question'] for q in questions], ['Q1', 'Q3'])

    def test_quiz_with_nothing_usable_is_an_error(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='[]'):
            with self.assertRaises(AIServiceError):
                generate_quiz_questions('t', 'c')

    def test_extracted_terms_skip_existing_and_duplicates(self):
        raw = '[{"term": "Overfitting", "definition": "d"}, {"term": "overfitting", "definition": "d"}, {"term": "Bias", "definition": "d2"}]'
        with patch('app.services.ai_service._call_lm_studio', return_value=raw):
            found = extract_terms('t', '<p>c</p>', existing=['bias'])
        self.assertEqual([t['term'] for t in found], ['Overfitting'])


class PracticeApiTests(unittest.TestCase):
    def test_cached_questions_are_reused_and_memos_are_never_quizzed(self):
        cached = [{'id': 'q1', 'recordId': 'r1'}]
        with patch.object(practice.practice_service, 'get_questions', side_effect=lambda p, r: cached if r == 'r1' else []), \
             patch.object(practice.practice_service, 'get_record', return_value={'id': 'r2', 'sourceType': 'Memo'}), \
             patch.object(practice, 'generate_quiz_questions') as generate:
            result = practice.get_questions(practice.QuestionsRequest(recordIds=['r1', 'r2']), x_profile_id='p')
        self.assertEqual(result, {'questions': cached, 'failed': ['r2']})
        generate.assert_not_called()

    def test_new_questions_are_generated_and_saved(self):
        record = {'id': 'r1', 'title': 't', 'content': 'c', 'planetLanguage': 'en'}
        with patch.object(practice.practice_service, 'get_questions', return_value=[]), \
             patch.object(practice.practice_service, 'get_record', return_value=record), \
             patch.object(practice, 'generate_quiz_questions', return_value=[{'type': 'short'}]) as generate, \
             patch.object(practice.practice_service, 'save_questions', return_value=[{'id': 'new'}]) as save:
            result = practice.get_questions(practice.QuestionsRequest(recordIds=['r1']), x_profile_id='p')
        generate.assert_called_once_with('t', 'c', 'en')
        save.assert_called_once_with('p', 'r1', [{'type': 'short'}])
        self.assertEqual(result['questions'], [{'id': 'new'}])

    def test_all_failures_report_the_ai_server(self):
        with patch.object(practice.practice_service, 'get_questions', return_value=[]), \
             patch.object(practice.practice_service, 'get_record', return_value={'id': 'r1', 'title': 't', 'content': 'c', 'planetLanguage': 'ko'}), \
             patch.object(practice, 'generate_quiz_questions', side_effect=AIServiceError('x')):
            with self.assertRaises(HTTPException) as raised:
                practice.get_questions(practice.QuestionsRequest(recordIds=['r1']), x_profile_id='p')
        self.assertEqual(raised.exception.status_code, 502)

    def test_flashcard_grade_maps_to_score(self):
        with patch.object(terms.practice_service, 'review_term', return_value={'id': 't1'}) as review:
            terms.review_term('t1', terms.TermReview(grade='hard'), x_profile_id='p')
        review.assert_called_once_with('p', 't1', 3)


if __name__ == '__main__':
    unittest.main()
