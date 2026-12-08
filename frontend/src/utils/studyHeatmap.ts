import type { StudyDay } from '../store/appStore.ts';

export interface HeatCell { date: string; items: number; level: 0 | 1 | 2 | 3 | 4; future: boolean }

/** Darker cells for busier days. */
export const heatLevel = (items: number): HeatCell['level'] =>
  items <= 0 ? 0 : items < 5 ? 1 : items < 10 ? 2 : items < 20 ? 3 : 4;

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Week columns (Monday first) covering the last `weeks` weeks up to the week of `today`. */
export function buildHeatmap(days: StudyDay[], today: string, weeks = 20): HeatCell[][] {
  const byDate = new Map(days.map(day => [day.date, day.items]));
  const [y, m, d] = today.split('-').map(Number);
  const end = new Date(y, m - 1, d);
  const mondayOffset = (end.getDay() + 6) % 7;
  const start = new Date(end);
  start.setDate(end.getDate() - mondayOffset - (weeks - 1) * 7);
  const columns: HeatCell[][] = [];
  for (let w = 0; w < weeks; w++) {
    const column: HeatCell[] = [];
    for (let i = 0; i < 7; i++) {
      const day = new Date(start);
      day.setDate(start.getDate() + w * 7 + i);
      const date = iso(day);
      const items = byDate.get(date) ?? 0;
      column.push({ date, items, level: heatLevel(items), future: date > today });
    }
    columns.push(column);
  }
  return columns;
}
