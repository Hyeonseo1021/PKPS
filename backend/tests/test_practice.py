import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app.api import practice, terms
from app.services import ai_service
from app.services.ai_service import AIServiceError, extract_terms, generate_feynman_question, generate_quiz_questions
from app.services.srs import GRADE_SCORES, next_review, schedule_after_review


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

    def test_early_practice_does_not_stretch_the_schedule(self):
        from datetime import datetime, timezone
        now = datetime(2026, 12, 9, 3, 0, tzinfo=timezone.utc)
        record = {"reviewStage": 1, "interval": 6, "easeFactor": 2.5, "nextReviewDate": "2026-12-14"}
        # Going well before the date: schedule unchanged.
        self.assertEqual(set(schedule_after_review(record, 5, now, timezone.utc)), {"reviewedAt"})
        # Forgetting before the date: back to tomorrow.
        forgot = schedule_after_review(record, 1, now, timezone.utc)
        self.assertEqual((forgot["reviewStage"], forgot["nextReviewDate"]), (0, "2026-12-10"))

    def test_due_or_new_records_move_forward(self):
        from datetime import datetime, timezone
        now = datetime(2026, 12, 9, 3, 0, tzinfo=timezone.utc)
        due = schedule_after_review({"reviewStage": 1, "interval": 6, "easeFactor": 2.5, "nextReviewDate": "2026-12-09"}, 4, now, timezone.utc)
        self.assertEqual((due["reviewStage"], due["nextReviewDate"]), (2, "2026-12-15"))
        new = schedule_after_review({}, 4, now, timezone.utc)
        self.assertEqual(new["nextReviewDate"], "2026-12-10")

    def test_three_early_rounds_in_a_day_stay_on_one_day(self):
        from datetime import datetime, timezone
        now = datetime(2026, 12, 9, 3, 0, tzinfo=timezone.utc)
        record = {}
        for _ in range(3):
            record.update({k: v for k, v in schedule_after_review(record, 4, now, timezone.utc).items() if k != "reviewedAt"})
        self.assertEqual((record["interval"], record["nextReviewDate"]), (1, "2026-12-10"))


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


class StudyHistoryTests(unittest.TestCase):
    def test_understanding_moves_toward_the_score(self):
        from app.services.srs import blend_understanding
        self.assertEqual(blend_understanding(50, 5), 65)
        self.assertEqual(blend_understanding(50, 1), 35)
        self.assertEqual(blend_understanding(None, 3), 50)
        self.assertEqual(blend_understanding(100, 5), 100)

    def test_streak_counts_back_from_today_or_yesterday(self):
        from app.services.practice_service import study_streak
        days = {'2026-12-06', '2026-12-07', '2026-12-08'}
        self.assertEqual(study_streak(days, '2026-12-08'), 3)
        self.assertEqual(study_streak(days, '2026-12-09'), 3)
        self.assertEqual(study_streak(days, '2026-12-10'), 0)
        self.assertEqual(study_streak(set(), '2026-12-08'), 0)

    def test_blank_sheet_recall_updates_the_record_and_history(self):
        from app.api import missions
        payload = missions.BlankSheetEvaluationRequest(moonId='m', recordId='r', userAnswer='a')
        with patch.object(missions.neo4j_service, 'get_record_for_moon', return_value={'id': 'r', 'title': 't', 'content': 'c'}), \
             patch.object(missions, 'evaluate_blank_sheet', return_value={'remembered': ['a', 'b', 'c'], 'missed': ['d']}), \
             patch.object(missions.practice_service, 'apply_record_result') as apply, \
             patch.object(missions.practice_service, 'log_study') as log:
            missions.evaluate_blank_sheet_mission(payload, x_profile_id='p')
        apply.assert_called_once_with('p', 'r', 4)
        log.assert_called_once_with('p', items=1, correct=1)

    def test_stats_report_streak_and_today(self):
        rows = [{'date': '2026-12-07', 'items': 5}, {'date': '2026-12-08', 'items': 3}]
        with patch.object(practice, 'local_today', return_value='2026-12-08'), \
             patch.object(practice.practice_service, 'study_days', return_value=rows) as days:
            stats = practice.get_stats(days=7, x_profile_id='p')
        days.assert_called_once_with('p', '2026-12-02')
        self.assertEqual((stats['streak'], stats['todayItems']), (2, 3))


class FreshQuizTests(unittest.TestCase):
    def test_fresh_set_replaces_the_saved_one_and_avoids_old_questions(self):
        cached = [{'id': 'q1', 'recordId': 'r1', 'question': '옛 문제'}]
        made = [{'type': 'short', 'question': '새 문제', 'answer': 'a'}]
        with patch.object(practice.practice_service, 'get_questions', return_value=cached), \
             patch.object(practice.practice_service, 'get_record', return_value={'id': 'r1', 'title': 't', 'content': 'c', 'planetLanguage': 'ko'}), \
             patch.object(practice, 'generate_quiz_questions', return_value=made) as generate, \
             patch.object(practice.practice_service, 'delete_questions') as delete, \
             patch.object(practice.practice_service, 'save_questions', return_value=[{'id': 'q2'}]):
            result = practice.get_questions(practice.QuestionsRequest(recordIds=['r1'], fresh=True), x_profile_id='p')
        self.assertEqual(result['questions'], [{'id': 'q2'}])
        self.assertEqual(generate.call_args.kwargs['avoid'], ['옛 문제'])
        delete.assert_called_once_with('p', 'r1')

    def test_fresh_set_keeps_the_old_one_when_ai_fails(self):
        cached = [{'id': 'q1', 'recordId': 'r1', 'question': '옛 문제'}]
        with patch.object(practice.practice_service, 'get_questions', return_value=cached), \
             patch.object(practice.practice_service, 'get_record', return_value={'id': 'r1', 'title': 't', 'content': 'c', 'planetLanguage': 'ko'}), \
             patch.object(practice, 'generate_quiz_questions', side_effect=AIServiceError('offline')), \
             patch.object(practice.practice_service, 'delete_questions') as delete:
            result = practice.get_questions(practice.QuestionsRequest(recordIds=['r1'], fresh=True), x_profile_id='p')
        self.assertEqual(result, {'questions': cached, 'failed': []})
        delete.assert_not_called()


class ShortAnswerTests(unittest.TestCase):
    def test_ai_judgement_is_returned(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='{"correct": true, "reason": "같은 뜻이에요."}') as call:
            result = ai_service.grade_short_answer('과적합이란?', '훈련 데이터에만 맞춤', '학습 데이터에 너무 맞춰짐')
        self.assertEqual(result, {'correct': True, 'reason': '같은 뜻이에요.'})
        self.assertLessEqual(call.call_args.args[1], 0.2)

    def test_judgement_without_a_boolean_is_an_error(self):
        with patch('app.services.ai_service._call_lm_studio', return_value='{"correct": "maybe"}'):
            with self.assertRaises(AIServiceError):
                ai_service.grade_short_answer('q', 'a', 'b')
