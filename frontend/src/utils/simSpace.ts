// Stars and planets that pull on each other, seen from above. Only that one pull is written down;
// circles, ovals, falls and escapes come from how something is set moving. Sizes and times are shrunk to fit a screen.
import { josa } from './josa.ts';
import { reach, say, type LabGoal, type LabInfo, type LabState } from './simLab.ts';

export const SKY = { w: 40, h: 24 };
export type OrbId = 'comet' | 'planet' | 'giant' | 'star';
export const ORBS: Record<OrbId, { name: string; mass: number; r: number }> = {
  comet: { name: '혜성', mass: 0.01, r: 0.16 }, planet: { name: '행성', mass: 1, r: 0.32 }, giant: { name: '큰 행성', mass: 20, r: 0.6 }, star: { name: '별', mass: 400, r: 1.1 },
};
export interface Orb { id: number; kind: OrbId; mass: number; r: number; x: number; y: number; vx: number; vy: number; trail: number[]; turned: number; near: number; far: number; around: number | null }
export interface SpaceState extends LabState { nextId: number; orbs: Orb[]; focus: number | null; trailAt: number }

export const SPACE_GOALS: LabGoal[] = [
  { id: 'fall', title: '행성을 별로 떨어뜨리기', hint: '밀지 않고 그냥 놓으면 어떻게 될까요?', learned: '우주에서도 모든 물체는 서로 끌어당긴다. 옆으로 움직이지 않으면 그대로 별에 떨어진다.' },
  { id: 'orbit', title: '행성이 별을 세 바퀴 돌게 하기', hint: '별 쪽이 아니라 옆으로 던져야 해요.', learned: '궤도를 도는 것은 떨어지지 않는 것이 아니라, 옆으로 가는 만큼 계속 떨어지면서 별을 비켜 가는 것이다.' },
  { id: 'oval', title: '길쭉한 궤도로 두 바퀴 돌게 하기', hint: '둥근 궤도가 되는 속도보다 조금 느리거나 빠르게 던져 보세요.', learned: '대부분의 궤도는 타원이다. 별에 가까울 때 빨라지고 멀 때 느려진다(케플러 제2법칙).' },
  { id: 'escape', title: '별에서 완전히 벗어나게 하기', hint: '얼마나 빨라야 되돌아오지 않을까요?', learned: '어떤 속도보다 빠르면 끌어당기는 힘이 끝내 되돌리지 못한다(탈출 속도). 원 궤도 속도의 약 1.4배다.' },
  { id: 'binary', title: '별 두 개가 서로 두 바퀴 돌게 하기', hint: '가운데 별도 가만히 있지 않아요. 새 별을 옆으로 던져 보세요.', learned: '한쪽만 도는 것이 아니라 둘 다 함께 무게 중심을 돈다. 질량이 비슷하면 그 움직임이 뚜렷하게 보인다.' },
];
export const SPACE_SIM: LabInfo = { id: 'space', title: '우주', subject: '천문', goal: '별 둘레에 행성과 혜성을 던져 보세요. 던지는 속도에 따라 떨어지고, 돌고, 영영 떠나요. 별을 하나 더 놓을 수도 있어요.' };

const STEP = 1 / 480, GONE = 70, MOST = 16;

const orb = (id: number, kind: OrbId, x: number, y: number, vx = 0, vy = 0): Orb => ({ id, kind, mass: ORBS[kind].mass, r: ORBS[kind].r, x, y, vx, vy, trail: [], turned: 0, near: Infinity, far: 0, around: null });
export const newSpaceState = (): SpaceState => ({ time: 0, log: [], reached: [], nextId: 2, orbs: [orb(1, 'star', SKY.w / 2, SKY.h / 2)], focus: null, trailAt: 0 });

export function throwOrb(s: SpaceState, kind: OrbId, x: number, y: number, vx: number, vy: number): SpaceState {
  const fresh = orb(s.nextId, kind, x, y, vx, vy);
  return { ...s, nextId: s.nextId + 1, focus: fresh.id, orbs: [...s.orbs, fresh].slice(-MOST) };
}
export const removeOrb = (s: SpaceState, x: number, y: number): SpaceState => ({ ...s, orbs: s.orbs.filter(o => Math.hypot(o.x - x, o.y - y) > o.r + 0.5) });

function pulls(orbs: Orb[]) {
  const a = orbs.map(() => [0, 0]);
  for (let i = 0; i < orbs.length; i++) for (let j = i + 1; j < orbs.length; j++) {
    const p = orbs[i], q = orbs[j], dx = q.x - p.x, dy = q.y - p.y, d2 = Math.max(0.05, dx * dx + dy * dy), k = 1 / (d2 * Math.sqrt(d2));
    a[i][0] += dx * k * q.mass; a[i][1] += dy * k * q.mass; a[j][0] -= dx * k * p.mass; a[j][1] -= dy * k * p.mass;
  }
  return a;
}

function move(orbs: Orb[], dt: number) {
  const kick = () => pulls(orbs).forEach(([ax, ay], i) => { orbs[i].vx += (ax * dt) / 2; orbs[i].vy += (ay * dt) / 2; });
  kick();
  for (const o of orbs) { o.x += o.vx * dt; o.y += o.vy * dt; }
  kick();
}

/** The body it goes around: the one at least as heavy that pulls it most. */
const centre = (o: Orb, orbs: Orb[]) => orbs.filter(p => p !== o && p.mass >= o.mass && (p.mass > 100 || p.mass > 5 * o.mass))
  .reduce<Orb | null>((best, p) => { const pull = (q: Orb) => q.mass / ((q.x - o.x) ** 2 + (q.y - o.y) ** 2); return !best || pull(p) > pull(best) ? p : best; }, null);

/** Below 0 it stays bound to the other; at 0 or more it can leave for good. */
export const bound = (o: Orb, c: Orb) => 0.5 * ((o.vx - c.vx) ** 2 + (o.vy - c.vy) ** 2) - (o.mass + c.mass) / Math.hypot(o.x - c.x, o.y - c.y);

/** Where something would go if it were let go now. */
export function foresee(s: SpaceState, kind: OrbId, x: number, y: number, vx: number, vy: number): number[] {
  const orbs = [...s.orbs.map(o => ({ ...o })), orb(0, kind, x, y, vx, vy)], me = orbs[orbs.length - 1], path: number[] = [];
  for (let i = 0; i < 700; i++) {
    move(orbs, 1 / 200);
    if (i % 8 === 0) path.push(me.x, me.y);
    if (orbs.some(o => o !== me && Math.hypot(o.x - me.x, o.y - me.y) < o.r + me.r)) break;
  }
  return path;
}

function merge(s: SpaceState) {
  for (let i = 0; i < s.orbs.length; i++) for (let j = i + 1; j < s.orbs.length; j++) {
    let a = s.orbs[i], b = s.orbs[j];
    if (Math.hypot(a.x - b.x, a.y - b.y) > (a.r + b.r) * 0.85) continue;
    if (b.mass > a.mass) [a, b] = [b, a];
    const m = a.mass + b.mass;
    Object.assign(a, { x: (a.x * a.mass + b.x * b.mass) / m, y: (a.y * a.mass + b.y * b.mass) / m, vx: (a.vx * a.mass + b.vx * b.mass) / m, vy: (a.vy * a.mass + b.vy * b.mass) / m, mass: m, r: Math.cbrt(a.r ** 3 + b.r ** 3) });
    s.orbs = s.orbs.filter(o => o !== b);
    if (s.focus === b.id) s.focus = a.id;
    if (a.kind === 'star' && b.kind !== 'star') { say(s, 'fall', `${josa(ORBS[b.kind].name, '이/가')} 별에 떨어져 합쳐졌어요.`); if (b.kind !== 'comet') reach(s, 'fall'); }
    else say(s, 'merge', a.kind === b.kind ? `${ORBS[a.kind].name} 두 개가 부딪쳐 하나가 됐어요.` : `${josa(ORBS[b.kind].name, '이/가')} ${ORBS[a.kind].name}에 부딪쳐 합쳐졌어요.`);
    return merge(s);
  }
}

/** We watch from the common centre, so that a pair of stars does not drift off together. */
function settle(s: SpaceState, seconds: number) {
  const all = s.orbs.reduce((m, o) => m + o.mass, 0), mean = (of: (o: Orb) => number) => s.orbs.reduce((sum, o) => sum + of(o) * o.mass, 0) / all;
  if (!all) return;
  const k = Math.min(1, seconds * 1.5), vx = mean(o => o.vx), vy = mean(o => o.vy), dx = (mean(o => o.x) - SKY.w / 2) * k, dy = (mean(o => o.y) - SKY.h / 2) * k;
  for (const o of s.orbs) { o.vx -= vx; o.vy -= vy; o.x -= dx; o.y -= dy; o.trail = o.trail.map((v, i) => v - (i % 2 ? dy : dx)); }
}

export function runSpace(before: SpaceState, seconds: number): SpaceState {
  const s = { ...before, orbs: before.orbs.map(o => ({ ...o })) };
  for (let i = Math.max(1, Math.round(seconds / STEP)); i > 0; i--) {
    const old = new Map(s.orbs.map(o => [o.id, { x: o.x, y: o.y }]));
    move(s.orbs, STEP);
    s.time += STEP;
    for (const o of s.orbs) {
      const c = centre(o, s.orbs);
      if (!c) continue;
      if (o.around !== c.id) Object.assign(o, { around: c.id, turned: 0, near: Infinity, far: 0 });
      const was = old.get(o.id)!, there = old.get(c.id)!, d = Math.hypot(o.x - c.x, o.y - c.y);
      const turn = Math.atan2(o.y - c.y, o.x - c.x) - Math.atan2(was.y - there.y, was.x - there.x);
      o.turned += turn > Math.PI ? turn - 2 * Math.PI : turn < -Math.PI ? turn + 2 * Math.PI : turn;
      o.near = Math.min(o.near, d); o.far = Math.max(o.far, d);
    }
    merge(s);
  }
  for (const o of s.orbs) {
    const c = s.orbs.find(p => p.id === o.around), turns = Math.abs(o.turned) / (2 * Math.PI);
    if (!c || c.kind !== 'star') continue;
    if (o.kind === 'star') { if (turns >= 2) reach(s, 'binary'); continue; }
    if (turns >= 3 && o.kind !== 'comet') reach(s, 'orbit');
    if (turns >= 2 && o.far > 2 * o.near) reach(s, 'oval');
    if (Math.hypot(o.x - c.x, o.y - c.y) > 30 && bound(o, c) > 0) { say(s, 'escape', `${josa(ORBS[o.kind].name, '이/가')} 별의 힘을 벗어나 영영 떠났어요.`); reach(s, 'escape'); s.orbs = s.orbs.filter(p => p !== o); }
  }
  settle(s, seconds);
  s.orbs = s.orbs.filter(o => Math.hypot(o.x - SKY.w / 2, o.y - SKY.h / 2) < GONE);
  if (s.time - s.trailAt >= 0.05) { s.trailAt = s.time; for (const o of s.orbs) o.trail = [...o.trail.slice(-238), o.x, o.y]; }
  return s;
}

export function spaceNews(s: SpaceState): string {
  const o = s.orbs.find(p => p.id === s.focus), c = o && s.orbs.find(p => p.id === o.around);
  if (!o || !c) return '';
  const away = ((o.x - c.x) * (o.vx - c.vx) + (o.y - c.y) * (o.vy - c.vy)) / Math.hypot(o.x - c.x, o.y - c.y), speed = Math.hypot(o.vx - c.vx, o.vy - c.vy);
  if (bound(o, c) > 0) return '너무 빨라서 별이 붙잡지 못하고 있어요.';
  if (Math.abs(away) < speed * 0.12) return '떨어지는 만큼 옆으로 가서 둥글게 돌고 있어요.';
  return away < 0 ? '별에 가까워지며 점점 빨라지고 있어요.' : '별에서 멀어지며 점점 느려지고 있어요.';
}
