// Speaking feedback for the alien call, worked out from what Whisper heard:
// pace, fillers and long silences. Content is graded by the AI separately.

export interface SpokenAnswer {
  text: string;
  /** Recording length in seconds. */
  duration: number;
  /** Seconds actually spent speaking. */
  speechDuration: number;
  /** Silences of 1.5 s or more between phrases. */
  pauses?: number;
}

export interface SpeakingFeedback {
  speakingSeconds: number;
  rate: number;
  rateUnit: string;
  pace: 'slow' | 'good' | 'fast';
  fillers: { word: string; count: number }[];
  fillerCount: number;
  pauses: number;
  silenceRatio: number;
}

// Hangul / kana / Han characters are counted one by one; other languages by words.
const CHARACTER_LANGUAGES: Record<string, RegExp> = {
  ko: /[가-힣]/g,
  ja: /[぀-ヿ一-鿿]/g,
  zh: /[一-鿿]/g,
};

// Comfortable spoken pace per language: [slow below, fast above].
const PACE: Record<string, { unit: string; range: [number, number] }> = {
  ko: { unit: '음절/분', range: [220, 380] },
  ja: { unit: '글자/분', range: [250, 420] },
  zh: { unit: '글자/분', range: [160, 280] },
  en: { unit: '단어/분', range: [100, 175] },
  es: { unit: '단어/분', range: [110, 190] },
  fr: { unit: '단어/분', range: [110, 190] },
  de: { unit: '단어/분', range: [95, 165] },
};

// Hesitations and verbal tics. Words that are also ordinary words (like Korean "그") are left out.
const FILLERS: Record<string, string[]> = {
  ko: ['음', '으음', '어', '어어', '아', '저기', '뭐랄까', '그러니까', '그니까', '막', '약간', '이제'],
  en: ['um', 'uh', 'erm', 'hmm', 'like', 'basically', 'actually', 'you know', 'i mean'],
  ja: ['えーと', 'えっと', 'あの', 'あのー', 'まあ', 'なんか', 'その'],
  zh: ['嗯', '那个', '就是', '然后', '这个'],
  es: ['eh', 'este', 'o sea', 'pues', 'bueno'],
  fr: ['euh', 'ben', 'genre', 'en fait', 'bon'],
  de: ['äh', 'ähm', 'also', 'halt', 'sozusagen'],
};

const normalize = (text: string) => ` ${text.toLowerCase().replace(/[.,!?;:…"'“”()\-–—。、，！？]+/g, ' ').replace(/\s+/g, ' ')} `;

function countFillers(text: string, language: string) {
  const words = FILLERS[language] ?? FILLERS.en;
  const spaced = normalize(text);
  return words
    .map(word => {
      // Space-delimited languages: whole words only. Japanese/Chinese: plain substring.
      const needle = CHARACTER_LANGUAGES[language] && language !== 'ko' ? word : ` ${word} `;
      let count = 0;
      for (let at = spaced.indexOf(needle); at !== -1; at = spaced.indexOf(needle, at + needle.length - 1)) count += 1;
      return { word, count };
    })
    .filter(entry => entry.count > 0)
    .sort((a, b) => b.count - a.count);
}

const units = (text: string, language: string) => {
  const pattern = CHARACTER_LANGUAGES[language];
  return pattern ? (text.match(pattern) ?? []).length : text.split(/\s+/).filter(Boolean).length;
};

/** Combined feedback over every voice answer in one call; null when nothing was spoken. */
export function speakingFeedback(answers: SpokenAnswer[], language: string): SpeakingFeedback | null {
  const spoken = answers.filter(answer => answer.text.trim() && answer.speechDuration > 0);
  if (spoken.length === 0) return null;
  const speakingSeconds = spoken.reduce((sum, a) => sum + a.speechDuration, 0);
  const totalSeconds = spoken.reduce((sum, a) => sum + Math.max(a.duration, a.speechDuration), 0);
  const text = spoken.map(a => a.text).join(' ');
  const pace = PACE[language] ?? PACE.en;
  const rate = Math.round(units(text, language) / (speakingSeconds / 60));
  const fillers = countFillers(text, language);
  return {
    speakingSeconds: Math.round(speakingSeconds),
    rate,
    rateUnit: pace.unit,
    pace: rate < pace.range[0] ? 'slow' : rate > pace.range[1] ? 'fast' : 'good',
    fillers,
    fillerCount: fillers.reduce((sum, f) => sum + f.count, 0),
    pauses: spoken.reduce((sum, a) => sum + (a.pauses ?? 0), 0),
    silenceRatio: totalSeconds > 0 ? Math.round((1 - speakingSeconds / totalSeconds) * 100) / 100 : 0,
  };
}
