// Fill-in-the-blank items built locally from a record's text — no AI call needed.
// Blanks come from words the learner already marked as important: glossary terms,
// bold text and tags.
import { tableRowsAsText } from './noteTables.ts';

export interface ClozeItem {
  recordId: string;
  /** Sentence pieces; objects are the blanks. */
  parts: Array<string | { blank: true }>;
  answer: string;
}

const ENTITIES: Record<string, string> = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

export function htmlToText(html: string): string {
  return tableRowsAsText(html)
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/blockquote)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z#0-9]+;/gi, entity => ENTITIES[entity] ?? ' ');
}

export function boldPhrases(html: string): string[] {
  return [...html.matchAll(/<(b|strong)\b[^>]*>(.*?)<\/\1>/gi)]
    .map(match => htmlToText(match[2]).trim())
    .filter(Boolean);
}

export function splitSentences(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap(line => line.split(/(?<=[.!?。])\s+/))
    .map(sentence => sentence.trim())
    .filter(sentence => sentence.length >= 8 && sentence.length <= 300);
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Up to `max` blanks for one record, each in a different sentence. Keywords earlier in the list win. */
export function buildCloze(recordId: string, html: string, keywords: string[], max = 2): ClozeItem[] {
  const sentences = splitSentences(htmlToText(html));
  const usedSentences = new Set<number>();
  const usedAnswers = new Set<string>();
  const items: ClozeItem[] = [];
  const candidates = [...new Set(keywords.map(k => k.trim()).filter(k => k.length >= 2))];

  for (const keyword of candidates) {
    if (items.length >= max) break;
    if (usedAnswers.has(keyword.toLowerCase())) continue;
    const pattern = new RegExp(escapeRegExp(keyword), 'gi');
    const index = sentences.findIndex((sentence, i) => !usedSentences.has(i) && pattern.test(sentence) && sentence.trim().toLowerCase() !== keyword.toLowerCase());
    pattern.lastIndex = 0;
    if (index === -1) continue;
    const parts: ClozeItem['parts'] = [];
    let last = 0;
    for (const match of sentences[index].matchAll(pattern)) {
      parts.push(sentences[index].slice(last, match.index));
      parts.push({ blank: true });
      last = (match.index ?? 0) + match[0].length;
    }
    parts.push(sentences[index].slice(last));
    usedSentences.add(index);
    usedAnswers.add(keyword.toLowerCase());
    items.push({ recordId, parts: parts.filter(part => part !== ''), answer: keyword });
  }
  return items;
}

/** Lenient match: case, spaces and punctuation don't matter. */
export function isClozeCorrect(input: string, answer: string): boolean {
  const normalize = (value: string) => value.toLowerCase().replace(/[\s.,·'"`()\-_/]/g, '');
  return normalize(input) !== '' && normalize(input) === normalize(answer);
}
