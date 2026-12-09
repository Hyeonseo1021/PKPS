import type { KnowledgeRecord, Term } from '../store/appStore.ts';
import { isTermDue } from './practice.ts';
import { getReviewDueType } from './reviewSchedule.ts';

export interface ForecastDay { date: string; weekday: string; records: number; terms: number }

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** How many notes and glossary cards come up for review on each of the next `days` days.
 *  Today also holds everything overdue and cards never reviewed. Memos are never reviewed. */
export function buildForecast(records: KnowledgeRecord[], terms: Term[], now: number, days = 7): ForecastDay[] {
  const start = new Date(now);
  const result: ForecastDay[] = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    result.push({ date: iso(day), weekday: i === 0 ? '오늘' : WEEKDAYS[day.getDay()], records: 0, terms: 0 });
  }
  const slot = (date: string) => result.find(d => d.date === date);
  for (const record of records) {
    if (record.sourceType === 'Memo') continue;
    if (getReviewDueType(record, now) !== null) result[0].records += 1;
    else if (record.nextReviewDate) {
      const target = slot(record.nextReviewDate.slice(0, 10));
      if (target) target.records += 1;
    }
  }
  for (const term of terms) {
    if (isTermDue(term, now)) result[0].terms += 1;
    else if (term.nextReviewDate) {
      const target = slot(term.nextReviewDate.slice(0, 10));
      if (target) target.terms += 1;
    }
  }
  return result;
}
