// The confidence gauge: before answering, say how sure you are. Afterwards it shows how well
// that feeling matches reality, and picks out confident mistakes and lucky guesses.

export type Confidence = 'sure' | 'maybe' | 'guess';
export const LEVELS: { level: Confidence; label: string; key: string; expected: number }[] = [
  { level: 'sure', label: '확실', key: '1', expected: 0.9 },
  { level: 'maybe', label: '아마', key: '2', expected: 0.6 },
  { level: 'guess', label: '모름', key: '3', expected: 0.25 },
];
export const MIN_RATED = 3;

export interface Rated { confidence: Confidence | null; correct: boolean }
export type Totals = Record<Confidence, { n: number; correct: number }>;
export const emptyTotals = (): Totals => ({ sure: { n: 0, correct: 0 }, maybe: { n: 0, correct: 0 }, guess: { n: 0, correct: 0 } });

export function tally(rows: Rated[], base: Totals = emptyTotals()): Totals {
  const out: Totals = { sure: { ...base.sure }, maybe: { ...base.maybe }, guess: { ...base.guess } };
  for (const r of rows) {
    if (!r.confidence) continue;
    out[r.confidence].n += 1;
    if (r.correct) out[r.confidence].correct += 1;
  }
  return out;
}

export interface Calibration {
  /** Below 0: more confident than right (overconfident); above 0: more right than confident. */
  bias: number;
  verdict: string;
  rated: number;
  levels: { level: Confidence; label: string; n: number; rate: number | null; expected: number }[];
}

/** How the stated confidence compares with the answers; null until enough answers are rated. */
export function calibrate(totals: Totals): Calibration | null {
  const rated = LEVELS.reduce((s, l) => s + totals[l.level].n, 0);
  if (rated < MIN_RATED) return null;
  const bias = LEVELS.reduce((s, l) => {
    const t = totals[l.level];
    return t.n ? s + t.n * (t.correct / t.n - l.expected) : s;
  }, 0) / rated;
  const verdict = bias < -0.15 ? '아는 줄 알았는데 틀리는 일이 많아요. 확실하다고 느낄 때 한 번 더 의심해 보세요.'
    : bias > 0.15 ? '생각보다 잘 알고 있어요. 조금 더 자신을 믿어도 돼요.'
      : '감이 정확해요. 내가 아는 것과 모르는 것을 잘 구분하고 있어요.';
  return {
    bias, verdict, rated,
    levels: LEVELS.map(l => ({ level: l.level, label: l.label, n: totals[l.level].n, rate: totals[l.level].n ? totals[l.level].correct / totals[l.level].n : null, expected: l.expected })),
  };
}

/** Needle angle in degrees for the half-circle gauge: -90 (far left, overconfident) … 90 (far right).
 *  The verdict's ±0.15 lands on the ±45° ticks, so the needle and the words always agree. */
export const needleAngle = (bias: number) => Math.max(-90, Math.min(90, bias * 300));

export const totalsKey = (profileId: string) => `pkps.confidence.${profileId}`;
export const ENABLED_KEY = 'pkps.confidence.on';
