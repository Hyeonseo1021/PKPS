"""Languages a planet can be studied in.

The code is stored on the planet and drives the alien call: which language the
question is asked in, which language Whisper transcribes, and whether feedback
should also correct grammar and expression.
"""

SUPPORTED_LANGUAGES: dict[str, str] = {
    "ko": "한국어",
    "en": "English",
    "ja": "日本語",
    "zh": "中文",
    "es": "Español",
    "fr": "Français",
    "de": "Deutsch",
}

DEFAULT_LANGUAGE = "ko"
LANGUAGE_PATTERN = r"^(" + "|".join(SUPPORTED_LANGUAGES) + r")$"


def normalize_language(code: str | None) -> str:
    return code if code in SUPPORTED_LANGUAGES else DEFAULT_LANGUAGE


def language_name(code: str | None) -> str:
    return SUPPORTED_LANGUAGES[normalize_language(code)]
