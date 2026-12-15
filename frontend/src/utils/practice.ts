import type { KnowledgeRecord, Planet, PracticeScope, Term } from '../store/appStore.ts';
import { getReviewDueType } from './reviewSchedule.ts';

const MEMO = 'Memo';
const todayString = (now: number) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** New cards (never reviewed) and cards whose date has come. */
export const isTermDue = (term: Pick<Term, 'nextReviewDate'>, now: number) =>
  !term.nextReviewDate || term.nextReviewDate.slice(0, 10) <= todayString(now);

const planetOfMoon = (planets: Planet[], moonId: string) => planets.find(p => p.moons.some(m => m.id === moonId));

/** Records a session uses: never memos; "today" only due ones; otherwise due first, then weakest. */
export function recordsInScope(scope: PracticeScope, records: KnowledgeRecord[], planets: Planet[], now: number): KnowledgeRecord[] {
  const notes = records.filter(r => r.sourceType !== MEMO);
  const isDue = (r: KnowledgeRecord) => getReviewDueType(r, now) !== null;
  let picked: KnowledgeRecord[];
  switch (scope.kind) {
    case 'today': return notes.filter(isDue);
    case 'record': return notes.filter(r => r.id === scope.recordId);
    case 'moon': picked = notes.filter(r => r.moonId === scope.moonId); break;
    case 'planet': picked = notes.filter(r => planetOfMoon(planets, r.moonId)?.id === scope.planetId); break;
    case 'event': {
      const { planetId, recordIds } = scope.event;
      if (planetId) { picked = notes.filter(r => planetOfMoon(planets, r.moonId)?.id === planetId); break; }
      // The event chose these notes (in its own order).
      return recordIds.map(id => notes.find(r => r.id === id)).filter((r): r is KnowledgeRecord => Boolean(r));
    }
    case 'weak':
      return scope.recordIds.map(id => notes.find(r => r.id === id)).filter((r): r is KnowledgeRecord => Boolean(r));
  }
  return [...picked].sort((a, b) => Number(isDue(b)) - Number(isDue(a)) || a.understandingLevel - b.understandingLevel);
}

/** Glossary terms a session uses; "today" only due ones, otherwise due first. */
export function termsInScope(scope: PracticeScope, terms: Term[], records: KnowledgeRecord[], now: number): Term[] {
  let picked: Term[];
  switch (scope.kind) {
    case 'today': return terms.filter(t => isTermDue(t, now));
    case 'planet': picked = terms.filter(t => t.planetId === scope.planetId); break;
    case 'moon': {
      const recordIds = new Set(records.filter(r => r.moonId === scope.moonId).map(r => r.id));
      picked = terms.filter(t => t.moonId === scope.moonId || (t.sourceRecordId && recordIds.has(t.sourceRecordId)));
      break;
    }
    case 'record': picked = terms.filter(t => t.sourceRecordId === scope.recordId); break;
    case 'event': {
      const { planetId, termIds } = scope.event;
      if (planetId) { picked = terms.filter(t => t.planetId === planetId); break; }
      return termIds.map(id => terms.find(t => t.id === id)).filter((t): t is Term => Boolean(t));
    }
    case 'weak':
      return scope.termIds.map(id => terms.find(t => t.id === id)).filter((t): t is Term => Boolean(t));
  }
  return [...picked].sort((a, b) => Number(isTermDue(b, now)) - Number(isTermDue(a, now)));
}

/** 1 (all wrong) .. 5 (all right) for the record's review schedule. */
export const scoreFromResults = (correct: number, total: number) => (total > 0 ? 1 + Math.round((4 * correct) / total) : null);

/** Round-robin mix so the same kind of question does not come many times in a row. */
export function interleave<T>(...lists: T[][]): T[] {
  const result: T[] = [];
  const longest = Math.max(0, ...lists.map(list => list.length));
  for (let i = 0; i < longest; i++) for (const list of lists) if (i < list.length) result.push(list[i]);
  return result;
}
