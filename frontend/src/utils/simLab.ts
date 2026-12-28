// What every lab without questions has in common: things that happen, and things worth bringing about.

export interface LabLine { at: number; id: string; text: string }
export interface LabGoal { id: string; title: string; hint: string; learned: string }
export interface LabInfo { id: string; title: string; subject: string; goal: string }
export interface LabState { time: number; log: LabLine[]; reached: string[] }

export const say = (s: LabState, id: string, text: string) => { s.log = [{ at: s.time, id, text }, ...s.log].slice(0, 30); };
export const reach = (s: LabState, id: string) => { if (!s.reached.includes(id)) s.reached = [...s.reached, id]; };
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** The newest line while it is fresh. */
export const fresh = (s: LabState, seconds: number) => (s.log[0] && s.time - s.log[0].at < seconds ? s.log[0].text : null);

/** A new start that keeps what was brought about and what happened. */
export const carry = <T extends LabState>(next: T, old: LabState): T => ({ ...next, reached: old.reached, log: old.log.map(l => ({ ...l, at: l.at - old.time - 1e3 })) });

/** Numbers that look random but come out the same from the same seed. */
export function dice(s: { seed: number }) {
  return () => { s.seed = (s.seed * 48271) % 2147483647; return s.seed / 2147483647; };
}
