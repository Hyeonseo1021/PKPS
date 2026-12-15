// Weak spots: notes and glossary cards worth practising again, with the reasons why.
//
//   low understanding  the note's understanding is under 60% (practice results move it)
//   recent misses      wrong in practice and not answered right since (space-event memory)
//   keeps slipping     a low ease factor: reviews scored poorly more than once
//   overdue            the review date passed three or more days ago
//
// Pure, so it can be tested; the sidebar lists the top ones and "약점 연습" practises them.
import type { KnowledgeRecord, Term } from '../store/appStore.ts';
import type { Miss } from './spaceEvents.ts';

export interface WeakSpot {
  kind: 'record' | 'term';
  id: string;
  title: string;
  reasons: string[];
  score: number;
}

const DAY = 24 * 60 * 60 * 1000;
const MEMO = 'Memo';
export const WEAK = { understandingBelow: 60, easeBelow: 2.3, overdueDays: 3, minScore: 1 };

const localDay = (now: number) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Whole days between a YYYY-MM-DD date and today (local), positive when the date has passed. */
const daysLate = (date: string | null | undefined, now: number) => {
  if (!date) return 0;
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  const today = new Date(`${localDay(now)}T00:00:00`);
  return Math.round((today.getTime() - new Date(y, m - 1, d).getTime()) / DAY);
};

function common(item: { easeFactor?: number; reviewStage?: number; nextReviewDate?: string | null }, misses: number, now: number) {
  const reasons: string[] = [];
  let score = 0;
  if (misses > 0) {
    score += 1.5 * misses;
    reasons.push(misses > 1 ? `최근 ${misses}번 틀림` : '최근 틀림');
  }
  if (item.easeFactor !== undefined && item.easeFactor < WEAK.easeBelow) {
    score += (2.5 - item.easeFactor) * 3;
    reasons.push('자꾸 헷갈림');
  }
  const late = daysLate(item.nextReviewDate, now);
  if (late >= WEAK.overdueDays) {
    score += Math.min(late, 30) / 10;
    reasons.push(`${late}일 밀림`);
  }
  return { reasons, score };
}

export function findWeakSpots(records: KnowledgeRecord[], terms: Term[], misses: Miss[], now: number, limit = 8): WeakSpot[] {
  const missCount = new Map<string, number>();
  for (const miss of misses) missCount.set(`${miss.kind}:${miss.id}`, (missCount.get(`${miss.kind}:${miss.id}`) ?? 0) + 1);

  const spots: WeakSpot[] = [];
  for (const record of records) {
    if (record.sourceType === MEMO) continue;
    const { reasons, score: base } = common(record, missCount.get(`record:${record.id}`) ?? 0, now);
    let score = base;
    if (record.understandingLevel < WEAK.understandingBelow) {
      score += (WEAK.understandingBelow - record.understandingLevel) / 20;
      reasons.unshift(`이해도 ${record.understandingLevel}%`);
    }
    if (score >= WEAK.minScore) spots.push({ kind: 'record', id: record.id, title: record.title, reasons, score });
  }
  for (const term of terms) {
    const { reasons, score } = common(term, missCount.get(`term:${term.id}`) ?? 0, now);
    if (score >= WEAK.minScore) spots.push({ kind: 'term', id: term.id, title: term.term, reasons, score });
  }
  return spots.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit);
}
