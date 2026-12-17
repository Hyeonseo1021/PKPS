// Shadowing: hear a sentence in the study language, say it back, see which words came through.
import type { KnowledgeRecord, Term } from '../store/appStore.ts';
import { htmlToText } from './cloze.ts';
import { needsKoreanMeaning } from './languages.ts';

export interface ShadowSentence { text: string; recordId?: string; termId?: string }

const MIN_WORDS = 3;
const MAX_WORDS = 22;
const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Sentences worth saying aloud: in the study language (no Hangul), 3 to 22 words, no duplicates.
 *  Term examples first (short and made for speaking), then sentences from the notes. */
export function shadowSentences(records: KnowledgeRecord[], terms: Term[], max = 8): ShadowSentence[] {
  const seen = new Set<string>();
  const picked: ShadowSentence[] = [];
  const add = (raw: string, from: Omit<ShadowSentence, 'text'>) => {
    const text = raw.replace(/\s+/g, ' ').trim();
    const key = text.toLowerCase();
    if (!text || seen.has(key) || !needsKoreanMeaning(text)) return;
    const words = wordCount(text);
    if (words < MIN_WORDS || words > MAX_WORDS) return;
    seen.add(key);
    picked.push({ text, ...from });
  };
  for (const term of terms) if (term.example) add(term.example, { termId: term.id });
  for (const record of records) {
    if (record.sourceType === 'Memo') continue;
    const text = `${record.summary}\n${htmlToText(record.content)}`;
    for (const sentence of text.split(/(?<=[.!?])\s+|\n+/)) add(sentence, { recordId: record.id });
  }
  return picked.slice(0, max);
}

const normalize = (word: string) => word.toLowerCase().replace(/[’']/g, "'").replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '');

export interface ShadowResult {
  /** The sentence's words in order, each marked as said or missed. */
  words: { word: string; said: boolean }[];
  /** Words said that are not in the sentence. */
  extra: string[];
  /** Share of the sentence's words said, 0..100. */
  score: number;
}

/** Lines up what was heard with the sentence (longest common subsequence of words). */
export function compareShadow(target: string, heard: string): ShadowResult {
  const words = target.split(/\s+/).filter(Boolean);
  const a = words.map(normalize);
  const spoken = heard.split(/\s+/).filter(Boolean);
  const b = spoken.map(normalize);
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i][j] = a[i] && a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const said = new Array<boolean>(a.length).fill(false);
  const used = new Array<boolean>(b.length).fill(false);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] && a[i] === b[j]) { said[i] = true; used[j] = true; i++; j++; }
    else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  const counted = a.filter(Boolean).length || 1;
  return {
    words: words.map((word, i) => ({ word, said: said[i] || !a[i] })),
    extra: spoken.filter((_, j) => !used[j] && b[j]),
    score: Math.round((100 * said.filter((ok, i) => ok && a[i]).length) / counted),
  };
}

/** Counts as done when most of the sentence came through. */
export const SHADOW_PASS = 80;
