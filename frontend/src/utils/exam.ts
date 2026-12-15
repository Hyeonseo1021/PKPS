// Exam mode: what is left to review in a subject before its exam (see backend exam_service).
import type { KnowledgeRecord, Planet, Term } from '../store/appStore.ts';
import { getReviewDueType } from './reviewSchedule.ts';

const DAY = 24 * 60 * 60 * 1000;
const localDay = (time: number) => {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const midnight = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};

export interface ExamStatus {
  date: string;
  name: string;
  /** Days until the exam: 0 on the day itself, negative once it has passed. */
  daysLeft: number;
  /** Notes and cards to review from today until the day before the exam. */
  remaining: number;
  /** About how many a day to get through them. */
  perDay: number;
}

export function examStatus(planet: Planet, records: KnowledgeRecord[], terms: Term[], now: number): ExamStatus | null {
  if (!planet.examDate) return null;
  const today = localDay(now);
  const daysLeft = Math.round((midnight(planet.examDate) - midnight(today)) / DAY);
  const eve = localDay(midnight(planet.examDate) - DAY / 2);
  const moonIds = new Set(planet.moons.map(m => m.id));
  const beforeExam = (date: string | null | undefined) => !date || date.slice(0, 10) <= eve;
  const notes = records.filter(r => moonIds.has(r.moonId) && r.sourceType !== 'Memo'
    && (getReviewDueType(r, now) !== null || (r.nextReviewDate ? beforeExam(r.nextReviewDate) : false)));
  const cards = terms.filter(t => t.planetId === planet.id && beforeExam(t.nextReviewDate));
  const remaining = daysLeft > 0 ? notes.length + cards.length : 0;
  return { date: planet.examDate, name: planet.examName || '시험', daysLeft, remaining, perDay: daysLeft > 0 ? Math.ceil(remaining / daysLeft) : 0 };
}

/** The nearest exam still ahead (today included), for the sidebar. */
export function nextExam(planets: Planet[], now: number): { planet: Planet; daysLeft: number } | null {
  const today = midnight(localDay(now));
  let best: { planet: Planet; daysLeft: number } | null = null;
  for (const planet of planets) {
    if (!planet.examDate) continue;
    const daysLeft = Math.round((midnight(planet.examDate) - today) / DAY);
    if (daysLeft >= 0 && (!best || daysLeft < best.daysLeft)) best = { planet, daysLeft };
  }
  return best;
}

export const dDay = (daysLeft: number) => (daysLeft === 0 ? 'D-day' : daysLeft > 0 ? `D-${daysLeft}` : `D+${-daysLeft}`);
