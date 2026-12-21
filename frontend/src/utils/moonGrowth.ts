/** How far a moon (topic) has been settled, from its notes: an untouched rock becomes a
 *  landing site, a base and finally a city of lights as notes pile up and are understood.
 *  Notes left long past their review date make it cool down: lights dim, frost creeps in. */
export interface GrowthNote {
  understandingLevel: number;
  sourceType?: string;
  nextReviewDate?: string | null;
  updatedAt?: string;
  createdAt?: string;
}

export type GrowthStage = 0 | 1 | 2 | 3;
export const STAGE_NAMES = ['미개척', '착륙', '기지', '도시'] as const;
const STAGE_HINTS = [
  '기록을 하나 남기면 착륙해요.',
  '기록을 늘리고 연습해서 이해도를 올리면 기지가 들어서요.',
  '기록 3개 이상, 평균 이해도를 높이면 도시가 돼요.',
  '도시가 됐어요. 복습만 밀리지 않게 지켜 주세요.',
];

export interface Growth {
  stage: GrowthStage;
  /** 0 = well kept, 1 = left to freeze (most notes long overdue, nothing touched for weeks). */
  neglect: number;
  notes: number;
  average: number;
  label: string;
  hint: string;
  /** Lights on the surface, already dimmed by neglect. */
  lights: number;
}

const DAY = 24 * 60 * 60 * 1000;
const LIGHTS = [0, 4, 16, 48];
const dayOf = (now: number) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function moonGrowth(all: GrowthNote[], now: number): Growth {
  const notes = all.filter(n => n.sourceType !== 'Memo');
  if (notes.length === 0) {
    return { stage: 0, neglect: 0, notes: 0, average: 0, label: STAGE_NAMES[0], hint: STAGE_HINTS[0], lights: 0 };
  }
  const average = Math.round(notes.reduce((sum, n) => sum + (n.understandingLevel || 0), 0) / notes.length);
  // Understanding counts most; a few more notes help, up to six.
  const score = average + Math.min(notes.length, 6) * 4;
  let stage: GrowthStage = score < 55 ? 1 : score < 85 ? 2 : 3;
  if (stage === 3 && notes.length < 3) stage = 2;

  const weekAgo = dayOf(now - 7 * DAY);
  const longOverdue = notes.filter(n => n.nextReviewDate && n.nextReviewDate.slice(0, 10) <= weekAgo).length / notes.length;
  const last = Math.max(...notes.map(n => Date.parse(n.updatedAt || n.createdAt || '') || 0));
  const idleDays = last ? (now - last) / DAY : 0;
  const neglect = Math.min(1, Math.max(longOverdue, idleDays >= 30 ? 0.6 : idleDays >= 14 ? 0.3 : 0));

  const cooling = neglect >= 0.5;
  return {
    stage, neglect, notes: notes.length, average,
    label: cooling ? `${STAGE_NAMES[stage]} · 식어 가는 중` : STAGE_NAMES[stage],
    hint: cooling ? '오래 안 본 기록이 많아 불빛이 꺼져 가요. 복습하면 다시 밝아져요.' : STAGE_HINTS[stage],
    lights: Math.round(LIGHTS[stage] * (1 - 0.8 * neglect)),
  };
}
