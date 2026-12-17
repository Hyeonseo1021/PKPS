// Language a planet is studied in. The alien asks, listens and speaks in this language.
export interface StudyLanguage {
  code: string;
  label: string;
  /** BCP-47 tag used for speech synthesis voices. */
  speechTag: string;
}

export const STUDY_LANGUAGES: StudyLanguage[] = [
  { code: 'ko', label: '한국어', speechTag: 'ko-KR' },
  { code: 'en', label: 'English', speechTag: 'en-US' },
  { code: 'ja', label: '日本語', speechTag: 'ja-JP' },
  { code: 'zh', label: '中文', speechTag: 'zh-CN' },
  { code: 'es', label: 'Español', speechTag: 'es-ES' },
  { code: 'fr', label: 'Français', speechTag: 'fr-FR' },
  { code: 'de', label: 'Deutsch', speechTag: 'de-DE' },
];

export const DEFAULT_LANGUAGE = 'ko';

export const getStudyLanguage = (code?: string | null): StudyLanguage =>
  STUDY_LANGUAGES.find(lang => lang.code === code) ?? STUDY_LANGUAGES[0];

/** True for text with letters but no Hangul: a question asked in a study language. */
export const needsKoreanMeaning = (text: string) => /\p{L}/u.test(text) && !/[\u3131-\u318e\uac00-\ud7a3]/.test(text);
