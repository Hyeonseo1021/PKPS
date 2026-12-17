import unittest
from unittest.mock import patch

from app.api import practice as practice_api
from app.services import ai_service


class TranslateTests(unittest.TestCase):
    def setUp(self):
        ai_service._TRANSLATIONS.clear()

    def test_translation_is_remembered(self):
        with patch("app.services.ai_service._call_lm_studio", return_value='"과적합이란 무엇인가요?"') as call:
            self.assertEqual(ai_service.translate_to_korean(" What is overfitting? "), "과적합이란 무엇인가요?")
            self.assertEqual(ai_service.translate_to_korean("What is overfitting?"), "과적합이란 무엇인가요?")
        self.assertEqual(call.call_count, 1)
        self.assertLessEqual(call.call_args.args[1], 0.2)

    def test_empty_reply_is_an_error(self):
        with patch("app.services.ai_service._call_lm_studio", return_value="  "):
            with self.assertRaises(ai_service.AIServiceError):
                ai_service.translate_to_korean("Hi?")

    def test_memory_is_bounded(self):
        with patch("app.services.ai_service._call_lm_studio", return_value="뜻"):
            for i in range(ai_service._TRANSLATIONS_KEPT + 5):
                ai_service.translate_to_korean(f"q{i}")
        self.assertEqual(len(ai_service._TRANSLATIONS), ai_service._TRANSLATIONS_KEPT)

    def test_api(self):
        with patch.object(practice_api, "translate_to_korean", return_value="뜻") as tr:
            self.assertEqual(practice_api.translate(practice_api.TranslateRequest(text="Why?")), {"korean": "뜻"})
        tr.assert_called_once_with("Why?")


if __name__ == "__main__":
    unittest.main()
