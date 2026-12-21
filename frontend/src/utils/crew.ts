// Crew training: the rookie's ranks and what a graded lesson means for the note.

export interface CrewLesson {
  lessonId: string; recordId: string; title: string; moonId: string; moon: string; planetId: string;
  language: string; sentences: string[]; errors: number;
}
export interface CrewSentence {
  text: string; wrong: boolean; fix: string; why: string;
  marked: boolean; given: string; verdict: 'good' | 'partly' | 'no' | 'unknown' | null; comment: string;
}
export interface CrewResult {
  caught: number; errors: number; falseAlarms: number; passed: boolean; points: number;
  recordId: string; sentences: CrewSentence[];
}

export const CREW_NAME = '노바';
export const RANKS = [
  { at: 0, name: '훈련생' },
  { at: 6, name: '견습 승무원' },
  { at: 16, name: '승무원' },
  { at: 32, name: '선임 승무원' },
  { at: 55, name: '부함장' },
  { at: 85, name: '함장' },
] as const;

/** The rookie's rank for the points earned so far, and how far the next one is. */
export function rankOf(points: number): { name: string; index: number; next: { name: string; left: number } | null } {
  let index = 0;
  for (let i = 0; i < RANKS.length; i++) if (points >= RANKS[i].at) index = i;
  const next = RANKS[index + 1];
  return { name: RANKS[index].name, index, next: next ? { name: next.name, left: next.at - points } : null };
}

/** 1~5 for the note's review schedule: every mistake caught and fixed well is a 5. */
export function reviewScore(r: Pick<CrewResult, 'caught' | 'errors' | 'passed' | 'sentences'>): number {
  if (r.passed) return r.sentences.every(s => !s.wrong || s.verdict === 'good') ? 5 : 4;
  return r.caught > 0 ? 3 : 2;
}

export const pointsKey = (profileId: string) => `pkps.crew.${profileId}`;
