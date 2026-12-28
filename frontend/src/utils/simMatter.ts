// A box of particles that attract each other a little and cannot overlap. Solid, liquid and gas are not written anywhere:
// they are what the same particles do when it is cold, warm or hot, and when there is little or much room.
import { clamp, dice, reach, say, type LabGoal, type LabInfo, type LabState } from './simLab.ts';

export const BOX = { w: 30, h: 18 };
export const PARTICLES = 160;
export type Phase = 'solid' | 'liquid' | 'gas';
export interface MatterSetting { heat: number; lid: number }
export const START_MATTER: MatterSetting = { heat: 8, lid: 18 };

export interface MatterState extends LabState {
  seed: number;
  /** x, y, vx, vy of each. The first half is one colour, the second half the other. */
  p: Float64Array;
  lid: number;
  phase: Phase; phaseFor: number; seen: Phase;
  pressure: number; heat: number; mixed: number;
  /** Where each was a while ago, to tell shaking on the spot from wandering off. */
  was: Float64Array; wasAt: number; wander: number;
  /** The gas as it was with much room, to compare with once it is squeezed. */
  roomy: { pressure: number; heat: number } | null;
  history: { heat: number; pressure: number }[]; historyAt: number;
}

export const MATTER_GOALS: LabGoal[] = [
  { id: 'melt', title: '고체를 녹이기', hint: '온도를 조금씩 올리며 줄 맞춰 떨던 알갱이가 언제 자리를 떠나는지 보세요.', learned: '고체의 입자는 제자리에서 떨고 있다. 뜨거울수록 세게 떨고, 서로 붙잡는 힘을 이기면 자리를 바꾸며 흐른다(녹음).' },
  { id: 'boil', title: '모두 기체로 만들기', hint: '알갱이들이 서로를 뿌리치고 흩어질 만큼 뜨겁게 해 보세요.', learned: '입자가 충분히 빠르면 서로를 뿌리치고 흩어져 공간을 가득 채운다(기화). 입자 자체는 그대로다.' },
  { id: 'press', title: '기체를 눌러 압력을 두 배로 올리기', hint: '넓은 곳에서 기체로 만든 뒤, 온도는 그대로 두고 뚜껑을 내려 보세요.', learned: '압력은 입자가 벽을 두드리는 세기다. 온도가 같을 때 부피를 줄이면 더 자주 두드려 압력이 오른다(보일 법칙).' },
  { id: 'cool', title: '기체를 다시 액체나 고체로 되돌리기', hint: '흩어진 알갱이가 다시 붙잡히려면 어떻게 되어야 할까요?', learned: '식으면 입자가 느려져 서로 끌어당기는 힘에 다시 붙잡힌다(액화, 응고). 상태 변화는 되돌릴 수 있다.' },
  { id: 'mix', title: '젓지 않고 두 색을 고루 섞기', hint: '고체에서는 잘 섞이지 않아요.', learned: '입자는 저마다 제멋대로 움직여서 젓지 않아도 저절로 섞인다(확산). 뜨거울수록 빠르고, 고체에서는 거의 일어나지 않는다.' },
];
export const MATTER_SIM: LabInfo = { id: 'matter', title: '물질', subject: '화학', goal: '알갱이가 든 상자를 데우고, 식히고, 눌러 보세요. 얼고 녹고 끓는 일이 알갱이들의 움직임에서 저절로 생겨요.' };
export const PHASES: Record<Phase, string> = { solid: '고체', liquid: '액체', gas: '기체' };

const DT = 0.01, REACH = 2.5, WEIGHT = 0.03;
/** The scale on the screen, 0 to 100, in the units of the pull between two particles. */
const warmth = (heat: number) => 0.05 + (heat / 100) * 1.15;

export function newMatterState(): MatterState {
  const s: MatterState = {
    time: 0, log: [], reached: [], seed: 5, p: new Float64Array(PARTICLES * 4), lid: START_MATTER.lid, phase: 'solid', phaseFor: 0, seen: 'solid', pressure: 0, heat: START_MATTER.heat, mixed: 0,
    was: new Float64Array(PARTICLES * 4), wasAt: 0, wander: 0, roomy: null, history: [], historyAt: 0,
  };
  const rand = dice(s), wide = 20, gap = 1.12;
  for (let n = 0; n < PARTICLES; n++) {
    const column = Math.floor(n / (PARTICLES / wide)), row = n % (PARTICLES / wide);
    s.p[n * 4] = (BOX.w - wide * gap) / 2 + (column + (row % 2) / 2 + 0.25) * gap; s.p[n * 4 + 1] = 0.6 + row * gap * 0.866;
    s.p[n * 4 + 2] = (rand() - 0.5) * 0.9; s.p[n * 4 + 3] = (rand() - 0.5) * 0.9;
  }
  s.was.set(s.p);
  return s;
}

function forces(p: Float64Array, lid: number, f: Float64Array): number {
  f.fill(0);
  let push = 0;
  for (let i = 0; i < PARTICLES; i++) {
    const xi = p[i * 4], yi = p[i * 4 + 1];
    for (let j = i + 1; j < PARTICLES; j++) {
      const dx = xi - p[j * 4]; if (dx > REACH || dx < -REACH) continue;
      const dy = yi - p[j * 4 + 1]; if (dy > REACH || dy < -REACH) continue;
      const d2 = Math.max(0.6, dx * dx + dy * dy); if (d2 > REACH * REACH) continue;
      const a = 1 / (d2 * d2 * d2), k = (48 * a * a - 24 * a) / d2;
      f[i * 2] += k * dx; f[i * 2 + 1] += k * dy; f[j * 2] -= k * dx; f[j * 2 + 1] -= k * dy;
    }
    // Soft walls; what they push back with is the pressure.
    const wall = (gap: number) => { if (gap >= 0.5) return 0; const w = 60 * (0.5 - gap); push += w; return w; };
    f[i * 2] += wall(xi) - wall(BOX.w - xi);
    f[i * 2 + 1] += wall(yi) - wall(lid - yi) - WEIGHT;
  }
  return push / (2 * (BOX.w + lid));
}

export function runMatter(before: MatterState, setting: MatterSetting, seconds: number): MatterState {
  const s = { ...before, p: Float64Array.from(before.p) };
  const { p } = s, f = new Float64Array(PARTICLES * 2);
  const steps = Math.max(1, Math.round(seconds * 270));
  forces(p, s.lid, f);
  let push = 0;
  for (let n = 0; n < steps; n++) {
    s.lid += clamp(setting.lid - s.lid, -0.012, 0.012);
    for (let i = 0; i < PARTICLES; i++) { p[i * 4 + 2] += (f[i * 2] * DT) / 2; p[i * 4 + 3] += (f[i * 2 + 1] * DT) / 2; p[i * 4] = clamp(p[i * 4] + p[i * 4 + 2] * DT, 0.02, BOX.w - 0.02); p[i * 4 + 1] = clamp(p[i * 4 + 1] + p[i * 4 + 3] * DT, 0.02, s.lid - 0.02); }
    push += forces(p, s.lid, f);
    let motion = 0;
    for (let i = 0; i < PARTICLES; i++) { p[i * 4 + 2] += (f[i * 2] * DT) / 2; p[i * 4 + 3] += (f[i * 2 + 1] * DT) / 2; motion += p[i * 4 + 2] ** 2 + p[i * 4 + 3] ** 2; }
    // The box is held at the temperature chosen: speeds drift towards it.
    const now = motion / (2 * PARTICLES), k = clamp(Math.sqrt(1 + 0.006 * (warmth(setting.heat) / Math.max(now, 1e-6) - 1)), 0.97, 1.03);
    for (let i = 0; i < PARTICLES; i++) { p[i * 4 + 2] *= k; p[i * 4 + 3] *= k; }
    s.heat = ((now - 0.05) / 1.15) * 100;
  }
  s.time += seconds;
  s.pressure += (push / steps - s.pressure) * Math.min(1, seconds / 2.5);
  look(s, setting, seconds);
  return s;
}

/** What state it looks like from the outside. */
function look(s: MatterState, setting: MatterSetting, seconds: number) {
  const { p } = s;
  let near = 0, unlike = 0;
  for (let i = 0; i < PARTICLES; i++) for (let j = i + 1; j < PARTICLES; j++) {
    const d2 = (p[i * 4] - p[j * 4]) ** 2 + (p[i * 4 + 1] - p[j * 4 + 1]) ** 2;
    if (d2 < 2.4) { near++; if (i < PARTICLES / 2 !== j < PARTICLES / 2) unlike++; }
  }
  const neighbours = (2 * near) / PARTICLES;
  let far = 0;
  for (let i = 0; i < PARTICLES; i++) far += Math.hypot(p[i * 4] - s.was[i * 4], p[i * 4 + 1] - s.was[i * 4 + 1]);
  far /= PARTICLES;
  if (s.time - s.wasAt >= 4) { s.was = Float64Array.from(p); s.wasAt = s.time; s.wander = far; }
  // Among neighbours of one's own kind and the other, half are the other once all is mixed.
  s.mixed += (clamp((2 * unlike) / Math.max(1, near), 0, 1) - s.mixed) * Math.min(1, seconds / 2);
  // How close a gas is packed also depends on the room it has.
  const crowd = (PARTICLES / (BOX.w * s.lid)) * Math.PI * 2.4;
  const phase: Phase = neighbours < Math.max(1.9, crowd * 1.35) ? 'gas' : s.wander > (s.seen === 'solid' ? 1.2 : 0.9) ? 'liquid' : 'solid';
  s.phaseFor = phase === s.phase ? s.phaseFor + seconds : 0;
  s.phase = phase;
  if (s.phaseFor > 3 && phase !== s.seen) {
    const from = s.seen;
    s.seen = phase;
    if (phase === 'gas') { say(s, 'boil', '알갱이들이 서로를 뿌리치고 흩어졌어요. 이제 기체예요.'); reach(s, 'boil'); }
    else if (from === 'gas') { say(s, 'cool', `느려진 알갱이들이 서로 붙잡혔어요. 다시 ${phase === 'liquid' ? '액체' : '고체'}예요.`); reach(s, 'cool'); }
    else if (phase === 'liquid') { say(s, 'melt', '알갱이들이 자리를 바꾸며 흐르기 시작했어요. 고체가 녹았어요.'); reach(s, 'melt'); }
    else say(s, 'freeze', '알갱이들이 제자리에 묶였어요. 액체가 얼었어요.');
  }
  if (s.seen === 'gas' && s.lid > 15 && s.phaseFor > 6) s.roomy = { pressure: s.pressure, heat: setting.heat };
  if (s.roomy && Math.abs(s.roomy.heat - setting.heat) > 4) s.roomy = null;
  if (s.roomy && s.phase === 'gas' && s.lid < 12 && s.pressure > 2 * s.roomy.pressure) { if (!s.reached.includes('press')) say(s, 'press', '좁아진 만큼 알갱이가 벽을 더 자주 두드려요. 압력이 두 배가 넘었어요.'); reach(s, 'press'); }
  if (s.mixed > 0.8) { if (!s.reached.includes('mix')) say(s, 'mix', '젓지 않았는데도 두 색이 고루 섞였어요.'); reach(s, 'mix'); }
  if (s.time - s.historyAt >= 0.5) { s.historyAt = s.time; s.history = [...s.history.slice(-119), { heat: s.heat, pressure: s.pressure }]; }
}

export function matterNews(s: MatterState): string {
  return s.seen === 'solid' ? '알갱이들이 줄을 맞춘 채 제자리에서 떨고 있어요.' : s.seen === 'liquid' ? '서로 붙어 있지만 자리를 바꾸며 흘러 다녀요.' : '서로 떨어져서 날아다니며 벽을 두드려요.';
}
