// Numbers for the stats screen, from the daily study history (StudyDay) and progress points.
import type { StudyDay } from '../store/appStore.ts';

const DAY = 24 * 60 * 60 * 1000;
const shift = (iso: string, days: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(y, m - 1, d + days);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};

export interface DayPoint { date: string; items: number; correct: number; seconds: number; accuracy: number | null }

/** One point per day for the `span` days ending today, empty days included. */
export function dailySeries(days: StudyDay[], today: string, span = 30): DayPoint[] {
  const byDate = new Map(days.map(d => [d.date, d]));
  return Array.from({ length: span }, (_, i) => {
    const date = shift(today, i - span + 1);
    const day = byDate.get(date);
    const items = day?.items ?? 0;
    const correct = day?.correct ?? 0;
    return { date, items, correct, seconds: day?.seconds ?? 0, accuracy: items > 0 ? Math.round((100 * correct) / items) : null };
  });
}

export interface Summary { activeDays: number; items: number; accuracy: number | null; minutes: number }

export function summarize(points: DayPoint[]): Summary {
  const items = points.reduce((sum, p) => sum + p.items, 0);
  const correct = points.reduce((sum, p) => sum + p.correct, 0);
  return {
    activeDays: points.filter(p => p.items > 0).length,
    items,
    accuracy: items > 0 ? Math.round((100 * correct) / items) : null,
    minutes: Math.round(points.reduce((sum, p) => sum + p.seconds, 0) / 60),
  };
}

/** This period against the one before it (same length): accuracy points and item count change. */
export function compare(days: StudyDay[], today: string, span = 30) {
  const now = summarize(dailySeries(days, today, span));
  const before = summarize(dailySeries(days, shift(today, -span), span));
  return {
    now,
    before,
    accuracyChange: now.accuracy !== null && before.accuracy !== null ? now.accuracy - before.accuracy : null,
    itemsChange: now.items - before.items,
  };
}

export interface ProgressPoint { date: string; understanding: number; notes: number; mastered: number }

/** Change in understanding from a subject's first point in the window to its last. */
export function understandingChange(points: ProgressPoint[]): number | null {
  return points.length >= 2 ? points[points.length - 1].understanding - points[0].understanding : null;
}

/** x position (0..1) of a date inside the window ending today. */
export const datePosition = (date: string, today: string, span: number) => {
  const [y, m, d] = date.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  const daysAgo = Math.round((new Date(ty, tm - 1, td).getTime() - new Date(y, m - 1, d).getTime()) / DAY);
  return span <= 1 ? 1 : 1 - daysAgo / (span - 1);
};
