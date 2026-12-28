// A valley seen from the side, where things fall, fly, roll, slide and knock into each other.
// Only forces are written down: weight, air, the ground pushing back and rubbing. Curves, bounces and stops follow from them.
// Metres, kilograms and seconds.

import { josa } from './josa.ts';
import { clamp, reach, say, type LabGoal, type LabInfo, type LabLine } from './simLab.ts';

export const VALLEY = { w: 40, h: 24 };
export type ThingId = 'steel' | 'rubber' | 'box' | 'paper';
export type GravityId = 'moon' | 'mars' | 'earth' | 'jupiter';
export type FloorId = 'ice' | 'wood' | 'rubber';

export const THINGS: Record<ThingId, { name: string; mass: number; r: number; bounce: number; rolls: boolean }> = {
  steel: { name: '쇠공', mass: 100, r: 0.6, bounce: 0.3, rolls: true },
  rubber: { name: '고무공', mass: 5, r: 0.6, bounce: 0.88, rolls: true },
  box: { name: '상자', mass: 20, r: 0.6, bounce: 0.05, rolls: false },
  paper: { name: '종이공', mass: 0.1, r: 0.45, bounce: 0.2, rolls: true },
};
export const GRAVITY: Record<GravityId, { name: string; g: number }> = { moon: { name: '달', g: 1.6 }, mars: { name: '화성', g: 3.7 }, earth: { name: '지구', g: 9.8 }, jupiter: { name: '목성', g: 24.8 } };
/** grip: the most a floor can hold back, as a share of the weight on it. roll: what it takes from something rolling. */
export const FLOORS: Record<FloorId, { name: string; grip: number; roll: number }> = {
  ice: { name: '얼음', grip: 0.02, roll: 0.001 }, wood: { name: '나무', grip: 0.4, roll: 0.01 }, rubber: { name: '고무', grip: 1.4, roll: 0.03 },
};

export interface Setting { gravity: GravityId; air: boolean; floor: FloorId }
export const START_SETTING: Setting = { gravity: 'earth', air: true, floor: 'wood' };

export interface Body {
  id: number; kind: ThingId; x: number; y: number; vx: number; vy: number; angle: number; spin: number;
  held: boolean;
  /** On the ground this moment. */
  down: boolean;
  /** How it was last let go, until it lands. */
  flight: { x: number; y: number; at: number; speed: number } | null;
  /** Where it was last let go without a push, for how far up the other side it gets. */
  from: { x: number; y: number } | null;
  /** All its energy when it was let go or last hit something; what is missing now has become heat. */
  energy: number;
  still: number;
}

export interface MotionState {
  time: number; nextId: number; bodies: Body[]; focus: number | null;
  /** Where the one being watched was, every tenth of a second. */
  trail: { x: number; y: number }[]; trailAt: number;
  log: LabLine[]; reached: string[];
}

export const MOTION_GOALS: LabGoal[] = [
  { id: 'together', title: '종이공을 쇠공만큼 빨리 떨어뜨리기', hint: '종이공을 늦추는 것이 무엇인지 찾아 없애 보세요. 5 m보다 높은 곳에서요.',
    learned: '떨어지는 빠르기는 무게와 상관없다. 가벼운 것이 늦게 떨어지는 까닭은 공기의 저항이고, 공기가 없으면 모두 똑같이 떨어진다.' },
  { id: 'far', title: '바닥에서 던져 20 m 넘게 날리기', hint: '너무 높아도, 너무 낮아도 멀리 가지 못해요. 골짜기 바닥에서 던지고, 힘이 모자라면 다른 별로 가 보세요.',
    learned: '던진 물체는 옆으로는 그대로 가고 아래로는 점점 빨라져서 포물선을 그린다. 땅에서 던질 때는 약 45도에서 가장 멀리 가고, 중력이 약하면 더 멀리 간다.' },
  { id: 'across', title: '상자를 밀지 않고 반대편 언덕 6 m까지 올려 보내기', hint: '상자가 오르다 마는 까닭은 바닥에 있어요.',
    learned: '높은 곳의 에너지는 내려오며 속도가 되고, 오르며 다시 높이가 된다. 마찰과 공기가 열로 빼앗은 만큼만 낮은 곳까지 오른다.' },
  { id: 'handover', title: '부딪친 공은 멈추고 맞은 공이 이어서 가게 하기', hint: '무게가 같고 잘 튀는 두 공이 정면으로 부딪쳐야 해요.',
    learned: '부딪칠 때 두 물체의 운동량(질량 × 속도)을 더한 값은 변하지 않는다. 무게가 같고 잘 튀면 속도를 통째로 넘겨준다.' },
  { id: 'hold', title: '가파른 언덕에 상자를 세워 두기', hint: '바닥이 상자를 얼마나 붙잡느냐에 달렸어요.',
    learned: '비탈에서 물체를 끌어내리는 힘보다 마찰이 버틸 수 있는 힘이 크면 움직이지 않는다. 가파를수록 더 큰 마찰이 필요하다.' },
];

export const MOTION_SIM: LabInfo = { id: 'motion', title: '힘과 운동', subject: '물리', goal: '공과 상자를 던지고 굴리고 부딪쳐 보세요. 달이나 목성으로 옮기고, 공기를 없애고, 바닥을 얼음으로 바꿀 수도 있어요.' };

const LEFT = { top: 9, from: 3, to: 18 }, RIGHT = { top: 8, from: 26, to: 38 };
export const MOST_BODIES = 14;
/** The fastest something can be thrown. */
export const MAX_THROW = 16;
const STEP = 1 / 240;
const DRAG = 0.5 * 1.2 * 0.47;
const EVERY = 0.1;

/** Height of the ground: a hill on each side, flat between. */
export function ground(x: number): number {
  if (x < LEFT.to) return LEFT.top * 0.5 * (1 + Math.cos(Math.PI * clamp((x - LEFT.from) / (LEFT.to - LEFT.from), 0, 1)));
  return RIGHT.top * 0.5 * (1 - Math.cos(Math.PI * clamp((x - RIGHT.from) / (RIGHT.to - RIGHT.from), 0, 1)));
}
export const slope = (x: number) => (ground(x + 0.01) - ground(x - 0.01)) / 0.02;

/** The nearest point of the ground, and which way it faces. */
function touch(x: number, y: number) {
  let px = x;
  for (let i = 0; i < 4; i++) { const s = slope(px); px += ((x - px) + (y - ground(px)) * s) / (1 + s * s); }
  const s = slope(px), length = Math.hypot(1, s), nx = -s / length, ny = 1 / length;
  return { nx, ny, gap: (x - px) * nx + (y - ground(px)) * ny };
}

const inertia = (b: Body) => (THINGS[b.kind].rolls ? 0.4 * THINGS[b.kind].mass * THINGS[b.kind].r ** 2 : 0);
export const moving = (b: Body) => 0.5 * THINGS[b.kind].mass * (b.vx ** 2 + b.vy ** 2) + 0.5 * inertia(b) * b.spin ** 2;
/** Counted from where it lies on the valley floor. */
export const raised = (b: Body, s: Setting) => THINGS[b.kind].mass * GRAVITY[s.gravity].g * Math.max(0, b.y - THINGS[b.kind].r);
export const speedOf = (b: Body) => Math.hypot(b.vx, b.vy);

export const newMotionState = (): MotionState => ({ time: 0, nextId: 1, bodies: [], focus: null, trail: [], trailAt: 0, log: [], reached: [] });

const copy = (s: MotionState): MotionState => ({ ...s, bodies: s.bodies.map(b => ({ ...b })) });

export const bodyAt = (s: MotionState, x: number, y: number) => s.bodies.find(b => Math.hypot(b.x - x, b.y - y) < THINGS[b.kind].r + 0.3) ?? null;

/** Picks up what is there, or a new thing of the kind chosen. It stays in the air until it is let go. */
export function pick(before: MotionState, kind: ThingId, x: number, y: number): MotionState {
  const s = copy(before);
  let b = bodyAt(s, x, y);
  if (!b) {
    const { r } = THINGS[kind];
    b = { id: s.nextId++, kind, x: clamp(x, r, VALLEY.w - r), y, vx: 0, vy: 0, angle: 0, spin: 0, held: true, down: false, flight: null, from: null, energy: 0, still: 0 };
    const { gap, nx, ny } = touch(b.x, b.y);
    if (gap < r) { b.x += nx * (r - gap); b.y += ny * (r - gap); }
    s.bodies = [...s.bodies, b].slice(-MOST_BODIES);
  }
  Object.assign(b, { held: true, vx: 0, vy: 0, spin: 0, still: 0 });
  s.focus = b.id; s.trail = [];
  return s;
}

export function letGo(before: MotionState, setting: Setting, vx: number, vy: number): MotionState {
  const s = copy(before);
  const b = s.bodies.find(o => o.held);
  if (!b) return before;
  const speed = Math.hypot(vx, vy), k = speed > MAX_THROW ? MAX_THROW / speed : 1;
  Object.assign(b, { held: false, vx: vx * k, vy: vy * k, flight: { x: b.x, y: b.y, at: s.time, speed: speed * k }, from: speed < 0.5 ? { x: b.x, y: b.y } : null });
  b.energy = moving(b) + raised(b, setting);
  return s;
}

/** After the world is changed, what each thing has now is what it starts from. */
export function changed(before: MotionState, setting: Setting): MotionState {
  const s = copy(before);
  for (const b of s.bodies) { b.energy = moving(b) + raised(b, setting); b.flight = null; b.from = b.down && speedOf(b) < 0.1 ? { x: b.x, y: b.y } : null; }
  return s;
}

function land(s: MotionState, b: Body, setting: Setting) {
  const f = b.flight!;
  b.flight = null;
  const { name, r } = THINGS[b.kind];
  const topic = josa(name, '이/가');
  const fallen = f.y - b.y, took = s.time - f.at, away = Math.abs(b.x - f.x);
  if (f.speed < 0.5 && fallen > 2) {
    const alone = Math.sqrt((2 * fallen) / GRAVITY[setting.gravity].g);
    const slowed = took > alone * 1.08;
    say(s, 'drop', `${topic} ${fallen.toFixed(1)} m를 ${took.toFixed(1)}초 만에 떨어졌어요.${slowed ? ` 공기가 없으면 ${alone.toFixed(1)}초예요.` : ''}`);
    if (b.kind === 'paper' && fallen >= 5 && !slowed) reach(s, 'together');
  } else if (f.speed >= 0.5 && away > 3) {
    say(s, 'throw', `${topic} ${away.toFixed(1)} m를 날아갔어요.`);
    if (away > 20 && f.y < r + 1.5 && f.x > LEFT.to - 5) reach(s, 'far');
  }
}

function step(s: MotionState, setting: Setting, dt: number) {
  const { g } = GRAVITY[setting.gravity], floor = FLOORS[setting.floor];
  s.time += dt;
  for (const b of s.bodies) {
    if (b.held) continue;
    const { mass, r, bounce, rolls } = THINGS[b.kind];
    b.vy -= g * dt;
    if (setting.air) {
      const slow = 1 / (1 + ((DRAG * Math.PI * r * r) / mass) * speedOf(b) * dt);
      b.vx *= slow; b.vy *= slow;
    }
    b.x += b.vx * dt; b.y += b.vy * dt; b.angle += b.spin * dt;

    b.down = false;
    if (b.y < 11) {
      const { nx, ny, gap } = touch(b.x, b.y);
      if (gap < r) {
        b.x += nx * (r - gap); b.y += ny * (r - gap); b.down = true;
        if (b.flight) land(s, b, setting);
        const into = b.vx * nx + b.vy * ny;
        if (into < 0) {
          const push = -into * (1 + (into < -0.6 ? bounce : 0));
          b.vx += nx * push; b.vy += ny * push;
          // The floor rubs against the side that touches it, until that side no longer slides or its grip gives way.
          const tx = ny, ty = -nx;
          const slide = b.vx * tx + b.vy * ty - (rolls ? b.spin * r : 0);
          const rub = clamp(-slide / (rolls ? 3.5 : 1), -floor.grip * push, floor.grip * push);
          b.vx += tx * rub; b.vy += ty * rub;
          if (rolls) {
            b.spin -= (rub * r) / (0.4 * r * r);
            const along = b.vx * tx + b.vy * ty, less = clamp(-along, -floor.roll * push, floor.roll * push);
            b.vx += tx * less; b.vy += ty * less; b.spin += less / r;
          }
        }
        if (!rolls) b.angle = Math.atan2(-nx, ny);
      }
    }
    if (b.x < r || b.x > VALLEY.w - r) { b.x = clamp(b.x, r, VALLEY.w - r); b.vx *= -bounce; }
  }
  for (let i = 0; i < s.bodies.length; i++) for (let j = i + 1; j < s.bodies.length; j++) knock(s, s.bodies[i], s.bodies[j], setting);
}

function knock(s: MotionState, a: Body, b: Body, setting: Setting) {
  const A = THINGS[a.kind], B = THINGS[b.kind];
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-6;
  if (d >= A.r + B.r) return;
  const nx = dx / d, ny = dy / d, wa = a.held ? 0 : 1 / A.mass, wb = b.held ? 0 : 1 / B.mass;
  if (wa + wb === 0) return;
  const over = (A.r + B.r - d) / (wa + wb);
  a.x -= nx * over * wa; a.y -= ny * over * wa; b.x += nx * over * wb; b.y += ny * over * wb;
  const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (closing <= 0) return;
  const fast = speedOf(a), other = speedOf(b);
  const hit = (closing * (1 + (closing > 0.6 ? Math.sqrt(A.bounce * B.bounce) : 0))) / (wa + wb);
  a.vx -= nx * hit * wa; a.vy -= ny * hit * wa; b.vx += nx * hit * wb; b.vy += ny * hit * wb;
  for (const o of [a, b]) { o.energy = moving(o) + raised(o, setting); o.flight = null; o.from = null; }
  if (closing < 1.5 || a.held || b.held) return;
  const [mover, target, was] = fast > other ? [a, b, fast] : [b, a, other];
  const rested = Math.min(fast, other) < 0.15;
  const [m, t] = [THINGS[mover.kind], THINGS[target.kind]];
  if (rested && speedOf(mover) < was * 0.25 && speedOf(target) > was * 0.6) {
    say(s, 'hit', `${josa(m.name, '은/는')} 멈추고 ${josa(t.name, '이/가')} 속도를 이어받았어요.`);
    if (mover.kind !== 'box' && target.kind !== 'box') reach(s, 'handover');
  } else if (rested && m.mass > 3 * t.mass) say(s, 'hit', `무거운 ${josa(m.name, '은/는')} 거의 느려지지 않고 ${t.name}만 튕겨 나갔어요.`);
  else if (rested && t.mass > 3 * m.mass) say(s, 'hit', `${josa(t.name, '이/가')} 너무 무거워 ${m.name}만 되튀었어요.`);
}

/** The valley `seconds` later. */
export function runMotion(before: MotionState, setting: Setting, seconds: number): MotionState {
  const s = copy(before);
  const steps = Math.max(1, Math.round(seconds / STEP));
  for (let i = 0; i < steps; i++) { step(s, setting, STEP); judge(s); }
  return s;
}

function judge(s: MotionState) {
  for (const b of s.bodies) {
    b.still = !b.held && b.down && speedOf(b) < 0.05 ? b.still + STEP : 0;
    if (b.kind !== 'box') continue;
    if (b.still > 3 && Math.abs(slope(b.x)) > 0.6) reach(s, 'hold');
    if (b.from && b.from.x < LEFT.to && b.x > RIGHT.from && b.y - THINGS.box.r > 6) reach(s, 'across');
  }
  const seen = s.bodies.find(b => b.id === s.focus);
  if (seen && !seen.held && seen.still === 0 && s.time - s.trailAt >= EVERY) { s.trail = [...s.trail.slice(-59), { x: seen.x, y: seen.y }]; s.trailAt = s.time; }
}

/** What is going on with the one being watched, in one sentence. */
export function telling(s: MotionState, setting: Setting): string {
  const b = s.bodies.find(o => o.id === s.focus);
  if (!b) return '';
  if (b.held) return '그대로 놓으면 떨어지고, 끌었다 놓으면 그쪽으로 날아가요.';
  if (!b.down) return b.vy > 0.3 ? '올라가는 동안 속도가 높이로 바뀌고 있어요.' : '내려오는 동안 높이가 속도로 바뀌고 있어요.';
  const steep = Math.abs(slope(b.x)) > 0.15;
  if (b.still > 0) return steep ? '미끄러지려는 힘을 바닥의 마찰이 버티고 있어요.' : '바닥이 무게만큼 떠받쳐서 가만히 있어요.';
  if (steep) return b.vy > 0 ? '오르막을 오르며 속도가 높이로 바뀌고 있어요.' : '내리막을 내려오며 높이가 속도로 바뀌고 있어요.';
  return setting.floor === 'ice' ? '얼음 위라서 거의 느려지지 않아요.' : '바닥과 공기가 조금씩 속도를 빼앗고 있어요.';
}
