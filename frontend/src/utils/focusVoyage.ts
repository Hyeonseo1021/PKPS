// Focus voyage: a focus timer dressed as a flight to a planet. The clock is kept as
// "time flown" so pausing simply stops it; everything here is pure so it can be tested.

export const DURATIONS = [15, 25, 45, 60] as const;
/** Shorter than this and an early return is not written to the study history. */
export const MIN_CREDIT_SECONDS = 60;
/** How far a minute of focus flies, for the log's distance. */
const LY_PER_MINUTE = 0.1;

export interface Clock { flownMs: number; runningSince: number | null }
export const startClock = (now: number): Clock => ({ flownMs: 0, runningSince: now });
export const flown = (c: Clock, now: number) => c.flownMs + (c.runningSince === null ? 0 : Math.max(0, now - c.runningSince));
export const pause = (c: Clock, now: number): Clock => (c.runningSince === null ? c : { flownMs: flown(c, now), runningSince: null });
export const resume = (c: Clock, now: number): Clock => (c.runningSince === null ? { ...c, runningSince: now } : c);

/** "24:59", or "1:02:03" past an hour. Counts up from the remaining whole seconds. */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export const distanceText = (ms: number) => `${(Math.floor((ms / 60000) * LY_PER_MINUTE * 10) / 10).toFixed(1)}광년`;

/** The final consonant of a word's last syllable: null when it is not Hangul, 0 when there is none. */
function finalConsonant(word: string): number | null {
  const code = word.trim().slice(-1).charCodeAt(0) - 0xac00;
  return code >= 0 && code < 11172 ? code % 28 : null;
}
/** The word with 으로/로 after it. */
export function toward(word: string): string {
  const f = finalConsonant(word);
  return `${word}${f === null ? '(으)로' : f === 0 || f === 8 ? '로' : '으로'}`;
}
/** The word with 과/와 after it. */
export function and(word: string): string {
  const f = finalConsonant(word);
  return `${word}${f === null ? '와(과)' : f === 0 ? '와' : '과'}`;
}
/** The word with 을/를 after it. */
export function object(word: string): string {
  const f = finalConsonant(word);
  return `${word}${f === null ? '을(를)' : f === 0 ? '를' : '을'}`;
}
/** The word with 이/가 after it. */
export function subject(word: string): string {
  const f = finalConsonant(word);
  return `${word}${f === null ? '이(가)' : f === 0 ? '가' : '이'}`;
}

/** Radio lines along the way, each once its share of the flight has passed. */
export function voyageLog(flownMs: number, totalMs: number, destination: string): string[] {
  const share = totalMs > 0 ? flownMs / totalMs : 0;
  const lines: [number, string][] = [
    [0, `${toward(destination)} 출발. 항로 고정 완료.`],
    [0.25, '대기권을 벗어났어요. 지금부터는 조용한 우주예요.'],
    [0.5, '항로의 절반을 지났어요. 그대로 유지하세요.'],
    [0.75, `${subject(destination)} 시야에 들어왔어요.`],
    [0.9, '착륙 준비. 마지막 조금만 더.'],
  ];
  return lines.filter(([at]) => share >= at).map(([, text]) => text);
}

/** Seconds to write to the study history for a voyage that ended (finished or cut short). */
export const creditSeconds = (flownMs: number) => {
  const s = Math.round(flownMs / 1000);
  return s >= MIN_CREDIT_SECONDS ? Math.min(s, 24 * 3600) : 0;
};
