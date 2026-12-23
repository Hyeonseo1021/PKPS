// Training robot repair: the robot's firmware versions and what a graded lesson means for the note.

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
  /** The robot's points on the profile after this lesson (null if they couldn't be saved). */
  crewPoints?: number | null;
}

export const CREW_NAME = '노바';
export const RANKS = [
  { at: 0, name: 'v0.1' },
  { at: 6, name: 'v0.5' },
  { at: 16, name: 'v1.0' },
  { at: 32, name: 'v2.0' },
  { at: 55, name: 'v3.0' },
  { at: 85, name: 'v4.0' },
] as const;

/** The robot's firmware version for the points earned so far, and how far the next one is. */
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

