// A town where an illness passes between people who come close. The curve is not drawn from a formula:
// it is the count of who is ill, and it bends when people meet less, wear masks or are already immune. One second is one day.
import { clamp, dice, reach, say, type LabGoal, type LabInfo, type LabState } from './simLab.ts';

export const TOWN = { w: 40, h: 24 };
export const PEOPLE = 300;
export const BEDS = 12;
export type Health = 'well' | 'ill' | 'immune';
export interface Person { x: number; y: number; heading: number; health: Health; days: number; severe: boolean; vaccine: boolean; mask: number }
export interface Rules { contact: number; masks: 0 | 0.5 | 1 }
export const START_RULES: Rules = { contact: 100, masks: 0 };

export interface EpidemicState extends LabState {
  seed: number; people: Person[];
  /** Everyone who has caught it since the town was last free of it. */
  caught: number;
  over: boolean; peak: number; low: number; active: boolean;
  /** Share of the town that was vaccinated when it arrived. */
  shielded: number;
  history: { ill: number; severe: number }[]; historyAt: number;
}

export const EPIDEMIC_GOALS: LabGoal[] = [
  { id: 'wave', title: '아무것도 하지 않고 대유행 지켜보기', hint: '마을을 눌러 몇 사람이 병에 걸리게 하고 내버려 두세요. 마을의 60%가 걸리면 대유행이에요.', learned: '한 사람이 평균 한 명보다 많이 옮기면 환자는 갑절로 늘어난다. 걸릴 사람이 줄어들면 그제야 저절로 꺾인다.' },
  { id: 'flat', title: '병상을 넘기지 않고 유행을 끝내기', hint: '만남과 마스크를 조절해 보세요. 마을의 10%는 걸린 유행이어야 해요.', learned: '걸리는 사람의 수가 비슷해도 한꺼번에 몰리지 않으면 병원이 버틸 수 있다(곡선을 완만하게 하기).' },
  { id: 'again', title: '너무 일찍 풀어서 다시 유행하게 하기', hint: '줄어들 때 마음을 놓으면 어떻게 될까요?', learned: '환자가 줄어도 아직 걸리지 않은 사람이 많으면, 만남이 늘 때 다시 번진다.' },
  { id: 'shield', title: '백신으로 병이 퍼지지 못하게 하기', hint: '병이 들어오기 전에 백신을 놓고 나서 마을을 눌러 보세요. 만남과 마스크는 그대로 두고요.', learned: '면역이 있는 사람이 많으면 병이 옮겨 갈 길이 끊겨, 백신을 맞지 않은 사람까지 보호받는다(집단 면역).' },
];
export const EPIDEMIC_SIM: LabInfo = { id: 'epidemic', title: '감염병', subject: '보건', goal: '마을에 병을 들여보내 보세요. 만남을 줄이고, 마스크를 쓰고, 백신을 놓으며 병이 번지거나 사그라드는 모습을 지켜보세요.' };

const NEAR = 1.15, CATCH = 0.27, ILL_DAYS = 9, SEVERE = 0.14;

export function newEpidemicState(seed = 9): EpidemicState {
  const s: EpidemicState = { time: 0, log: [], reached: [], seed, people: [], caught: 0, over: false, peak: 0, low: 0, active: false, shielded: 0, history: [], historyAt: 0 };
  const rand = dice(s);
  s.people = Array.from({ length: PEOPLE }, () => ({ x: rand() * TOWN.w, y: rand() * TOWN.h, heading: rand() * 6.3, health: 'well' as const, days: 0, severe: false, vaccine: false, mask: rand() }));
  return s;
}
export const ill = (s: EpidemicState) => s.people.filter(p => p.health === 'ill').length;
export const severe = (s: EpidemicState) => s.people.filter(p => p.health === 'ill' && p.severe).length;
export const vaccinated = (s: EpidemicState) => s.people.filter(p => p.vaccine).length;

/** The three nearest to a spot come home ill. */
export function infect(before: EpidemicState, x: number, y: number): EpidemicState {
  const s = { ...before, people: before.people.map(p => ({ ...p })) };
  const near = s.people.filter(p => p.health === 'well').sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)).slice(0, 3);
  if (!near.length) return before;
  if (!s.active) Object.assign(s, { active: true, caught: 0, over: false, peak: 0, low: 0, shielded: vaccinated(s) / PEOPLE });
  for (const p of near) { Object.assign(p, { health: 'ill', days: 0, severe: false }); s.caught++; }
  return s;
}
/** A tenth of the town more. Those who are ill or already immune have no use for it. */
export function vaccinate(before: EpidemicState): EpidemicState {
  const s = { ...before, people: before.people.map(p => ({ ...p })) };
  s.people.filter(p => p.health === 'well').sort((a, b) => a.mask - b.mask).slice(0, PEOPLE / 10).forEach(p => { p.health = 'immune'; p.vaccine = true; });
  return s;
}

export function runEpidemic(before: EpidemicState, rules: Rules, days: number, untouched = rules.contact === 100 && rules.masks === 0): EpidemicState {
  const s = { ...before, people: before.people.map(p => ({ ...p })), time: before.time + days };
  const rand = dice(s), out = rules.contact / 100;
  for (const p of s.people) {
    // The severely ill are in bed.
    if (p.health === 'ill' && p.severe && p.days > 2) continue;
    p.heading += (rand() - 0.5) * 6 * days;
    p.x += Math.cos(p.heading) * 2.6 * out * days; p.y += Math.sin(p.heading) * 2.6 * out * days;
    if (p.x < 0 || p.x > TOWN.w || p.y < 0 || p.y > TOWN.h) { p.heading = Math.atan2(TOWN.h / 2 - p.y, TOWN.w / 2 - p.x); p.x = clamp(p.x, 0, TOWN.w); p.y = clamp(p.y, 0, TOWN.h); }
  }
  const masked = (p: Person) => (p.mask < rules.masks ? 0.45 : 1);
  for (const a of s.people) {
    if (a.health !== 'ill') continue;
    a.days += days;
    if (a.days > ILL_DAYS) { a.health = 'immune'; a.severe = false; continue; }
    // Meeting less also means keeping apart when passing.
    for (const b of s.people) if (b.health === 'well' && Math.hypot(a.x - b.x, a.y - b.y) < NEAR && rand() < CATCH * (0.25 + 0.75 * out) * masked(a) * masked(b) * days) { b.health = 'ill'; b.days = 0; b.severe = rand() < SEVERE; s.caught++; }
  }
  if (s.active) judge(s, untouched);
  if (s.time - s.historyAt >= 0.5) { s.historyAt = s.time; s.history = [...s.history.slice(-159), { ill: ill(s), severe: severe(s) }]; }
  return s;
}

function judge(s: EpidemicState, untouched: boolean) {
  const now = ill(s), beds = severe(s), share = s.caught / PEOPLE;
  if (beds > BEDS && !s.over) { s.over = true; say(s, 'beds', `중환자가 ${beds}명이에요. 병상 ${BEDS}개가 모두 찼어요.`); }
  if (share > 0.6 && untouched && !s.reached.includes('wave')) { say(s, 'wave', '마을 사람 열에 여섯이 넘게 병에 걸렸어요.'); reach(s, 'wave'); }
  if (now > s.peak) { s.peak = now; s.low = now; }
  s.low = Math.min(s.low, now);
  if (s.peak >= 15 && s.low < s.peak * 0.45 && now > s.low * 2 + 6) { say(s, 'again', '줄어들던 환자가 다시 늘고 있어요. 두 번째 유행이에요.'); reach(s, 'again'); s.peak = now; s.low = now; }
  if (now > 0) return;
  s.active = false;
  say(s, 'end', `유행이 끝났어요. 모두 ${s.caught}명이 걸렸어요.`);
  if (!s.over && share >= 0.1) reach(s, 'flat');
  if (s.shielded >= 0.3 && share < 0.1 && untouched) reach(s, 'shield');
}

export function epidemicNews(s: EpidemicState): string {
  const now = ill(s), past = s.history[Math.max(0, s.history.length - 8)]?.ill ?? now;
  if (now === 0) return s.caught ? '지금은 아픈 사람이 없어요.' : '';
  if (severe(s) > BEDS) return '병상이 모자라 치료받지 못하는 사람이 있어요.';
  if (now > past * 1.15) return '환자 한 명이 한 명보다 많이 옮겨서 점점 늘고 있어요.';
  if (now < past * 0.87) return '한 명이 한 명도 채 옮기지 못해서 줄고 있어요.';
  return '늘지도 줄지도 않고 버티고 있어요.';
}
