// Space radio: today's review read aloud like a short radio show. The show is a list of items (due
// notes first, then due term cards); each item becomes spoken lines. Pure, so it can be tested.
import { getStudyLanguage } from './languages.ts';

export interface RadioLine {
  text: string;
  /** BCP-47 tag of the voice that reads it. */
  lang: string;
  kind: 'host' | 'recap' | 'question' | 'answer' | 'term';
  /** Silence after the line, in ms (a question leaves time to answer in your head). */
  pauseMs: number;
}

export type RadioItem =
  | { kind: 'record'; id: string; title: string; planet: string }
  | { kind: 'term'; id: string; term: string; definition: string; language: string; planet: string };

export interface RadioSegment { recordId: string; title: string; planet: string; moon: string; recap: string[]; question: string; answer: string }

export const MAX_NOTES = 5;
export const MAX_TERMS = 5;
export const THINK_MS = 4000;
const KO = 'ko-KR';

type NoteLike = { id: string; title: string; moonId: string; understandingLevel?: number | null };
type TermLike = { id: string; term: string; definition: string; planetId: string };
type PlanetLike = { id: string; name: string; language?: string; moons: { id: string }[] };

/** Due notes (least understood first) and due term cards; with nothing due, the least understood notes. */
export function buildPlaylist(dueNotes: NoteLike[], dueTerms: TermLike[], allNotes: NoteLike[], planets: PlanetLike[]): RadioItem[] {
  const planetOfMoon = (moonId: string) => planets.find(p => p.moons.some(m => m.id === moonId));
  const byUnderstanding = (list: NoteLike[]) => [...list].sort((a, b) => (a.understandingLevel ?? 0) - (b.understandingLevel ?? 0));
  const notes = (dueNotes.length ? byUnderstanding(dueNotes) : byUnderstanding(allNotes).slice(0, 3)).slice(0, MAX_NOTES);
  const items: RadioItem[] = notes.map(n => ({ kind: 'record', id: n.id, title: n.title, planet: planetOfMoon(n.moonId)?.name ?? '' }));
  for (const t of dueTerms.filter(t => t.term.trim() && t.definition.trim()).slice(0, MAX_TERMS)) {
    const planet = planets.find(p => p.id === t.planetId);
    items.push({ kind: 'term', id: t.id, term: t.term.trim(), definition: t.definition.trim(), language: planet?.language ?? 'ko', planet: planet?.name ?? '' });
  }
  return items;
}

const host = (text: string, pauseMs = 600): RadioLine => ({ text, lang: KO, kind: 'host', pauseMs });

export function introLines(items: RadioItem[]): RadioLine[] {
  const notes = items.filter(i => i.kind === 'record').length;
  const terms = items.length - notes;
  const parts = [notes ? `기록 ${notes}개` : '', terms ? `용어 ${terms}개` : ''].filter(Boolean).join('와 ');
  return [host(`우주 라디오, 오늘의 복습 방송입니다. 오늘은 ${parts}를 함께 짚어 볼게요.`, 900)];
}

export function outroLines(): RadioLine[] {
  return [host('오늘 방송은 여기까지예요. 헷갈렸던 부분은 연습 화면에서 한 번 더 확인해 보세요.', 0)];
}

export function segmentLines(segment: RadioSegment, first: boolean): RadioLine[] {
  return [
    host(`${first ? '첫 번째' : '다음'} 기록, ${segment.title}입니다.`),
    ...segment.recap.map(text => ({ text, lang: KO, kind: 'recap' as const, pauseMs: 500 })),
    { text: segment.question, lang: KO, kind: 'question', pauseMs: THINK_MS },
    { text: segment.answer, lang: KO, kind: 'answer', pauseMs: 1200 },
  ];
}

/** A term card: the meaning first, a pause to recall the term, then the term in its own voice. */
export function termLines(item: Extract<RadioItem, { kind: 'term' }>): RadioLine[] {
  const lang = getStudyLanguage(item.language).speechTag;
  return [
    host('용어 퀴즈예요. 뜻을 듣고 용어를 떠올려 보세요.', 400),
    { text: item.definition, lang: KO, kind: 'question', pauseMs: THINK_MS - 1000 },
    { text: item.term, lang, kind: 'term', pauseMs: 1200 },
  ];
}
