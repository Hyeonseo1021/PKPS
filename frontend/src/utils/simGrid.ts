// A board to lay out a circuit on. Every point's voltage is worked out from the parts themselves, whatever shape they are
// laid in, so series, parallel and short circuits are not cases here: they are just what comes out.
import { reach, say, type LabGoal, type LabInfo, type LabState } from './simLab.ts';

export const BOARD = { cols: 8, rows: 5 };
export type PartKind = 'wire' | 'battery' | 'bulb' | 'resistor' | 'switch';
/** Which gap of the board: from point (x, y) to the right, or down. */
export type Gap = `${number},${number},${'r' | 'd'}`;
export interface GridPart {
  kind: PartKind;
  /** A battery the other way round; a switch that is shut. */
  flipped: boolean; shut: boolean;
  /** 0 to 1: how close it is to giving out. */
  strain: number; broken: boolean;
  /** Left in a battery, 0 to 1. */
  charge: number;
  /** Through it, along the gap; and how far the dots on it have moved. */
  amps: number; moved: number;
}
export interface GridState extends LabState { parts: Record<Gap, GridPart> }

export const KINDS: Record<PartKind, string> = { wire: '전선', battery: '전지', bulb: '전구', resistor: '저항', switch: '스위치' };
export const VOLTS = 9;
const OHMS = { wire: 0.02, battery: 0.5, bulb: 10, resistor: 10, switch: 0.02 };
const BULB_MOST = 14, BATTERY_MOST = 8;
/** What a bulb burns alone on one battery. */
export const FULL = (VOLTS / (OHMS.bulb + OHMS.battery)) ** 2 * OHMS.bulb;

export const GRID_GOALS: LabGoal[] = [
  { id: 'light', title: '전구에 불 켜기', hint: '전지에서 나온 길이 전구를 지나 다시 전지로 돌아와야 해요.', learned: '전류는 전지에서 나와 다시 전지로 돌아오는 끊기지 않은 길(닫힌 회로)이 있어야 흐른다.' },
  { id: 'series', title: '전구 두 개를 모두 어둡게 켜기', hint: '전류가 두 전구를 차례로 지나가게 해 보세요.', learned: '직렬로 이으면 저항이 더해져 전류가 줄고, 전지의 전압을 나누어 쓰므로 전구가 어두워진다.' },
  { id: 'parallel', title: '전지 하나로 전구 두 개를 모두 환하게 켜기', hint: '전구마다 전지로 돌아가는 길을 따로 내 주세요.', learned: '병렬로 이으면 전구마다 전지의 전압을 그대로 받아 환하다. 대신 전지에서 나오는 전류가 늘어 빨리 닳는다.' },
  { id: 'switch', title: '스위치로 두 전구 중 하나만 끄기', hint: '스위치는 끄고 싶은 전구의 길에만 있어야 해요.', learned: '병렬 회로에서는 한쪽 길을 끊어도 다른 길에는 전류가 계속 흐른다. 집 안의 전등이 따로 꺼지는 까닭이다.' },
  { id: 'burn', title: '전구를 태워 끊어지게 하기', hint: '전지를 같은 방향으로 더 이으면 어떻게 될까요?', learned: '전압이 두 배면 전류도 두 배, 전력은 네 배가 된다. 견딜 수 있는 전력을 넘으면 필라멘트가 끊어진다.' },
  { id: 'short', title: '전지를 합선시키기', hint: '전구나 저항 없이 전지의 양 끝을 바로 이어 보세요. 실제로 하면 위험해요.', learned: '저항이 거의 없는 길이 생기면 아주 큰 전류가 흐른다(합선). 전지와 전선이 뜨거워져 불이 날 수 있다.' },
];
export const GRID_SIM: LabInfo = { id: 'electric', title: '전기', subject: '물리', goal: '판 위에 전지, 전선, 전구를 마음대로 이어 보세요. 전류가 실제로 흐르는 대로 불이 켜지고, 전지가 닳고, 무리하면 타 버려요.' };

export const place = (kind: PartKind): GridPart => ({ kind, flipped: false, shut: true, strain: 0, broken: false, charge: 1, amps: 0, moved: 0 });
const ends = (gap: string): [number, number] => {
  const [x, y, way] = gap.split(','), a = Number(y) * BOARD.cols + Number(x);
  return [a, way === 'r' ? a + 1 : a + BOARD.cols];
};
export const onBoard = (x: number, y: number, way: string) => x >= 0 && y >= 0 && x < BOARD.cols - (way === 'r' ? 1 : 0) && y < BOARD.rows - (way === 'd' ? 1 : 0);

/** A battery and a bulb with one piece missing. */
export function newGridState(): GridState {
  const parts: Record<string, GridPart> = { '2,1,d': { ...place('battery'), flipped: true }, '5,1,d': place('bulb') };
  for (const gap of ['2,1,r', '4,1,r', '2,2,r', '3,2,r', '4,2,r']) parts[gap] = place('wire');
  return solve({ time: 0, log: [], reached: [], parts });
}

export const watts = (p: GridPart) => (p.broken ? 0 : p.amps ** 2 * OHMS[p.kind]);
const open = (p: GridPart) => p.broken || (p.kind === 'switch' && !p.shut);

/** Works out the current through every part from what meets at each point. */
function solve(s: GridState): GridState {
  const n = BOARD.cols * BOARD.rows, m = Array.from({ length: n }, (_, i) => { const row = new Float64Array(n + 1); row[i] = 1e-9; return row; });
  const push = (p: GridPart) => (p.kind === 'battery' ? (VOLTS * Math.min(1, p.charge * 12) * (p.flipped ? -1 : 1)) : 0);
  const all = Object.entries(s.parts);
  for (const [gap, p] of all) {
    if (open(p)) continue;
    const [a, b] = ends(gap), g = 1 / OHMS[p.kind], source = push(p) * g;
    m[a][a] += g; m[b][b] += g; m[a][b] -= g; m[b][a] -= g; m[a][n] -= source; m[b][n] += source;
  }
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r;
    [m[c], m[best]] = [m[best], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c || m[r][c] === 0) continue;
      const k = m[r][c] / m[c][c];
      for (let i = c; i <= n; i++) m[r][i] -= k * m[c][i];
    }
  }
  const volts = m.map((row, i) => row[n] / row[i]);
  const parts: Record<string, GridPart> = {};
  for (const [gap, p] of all) {
    const [a, b] = ends(gap), amps = open(p) ? 0 : (volts[a] - volts[b] + push(p)) / OHMS[p.kind];
    parts[gap] = { ...p, amps: Math.abs(amps) < 1e-4 ? 0 : amps };
  }
  return { ...s, parts };
}

const lit = (s: GridState) => Object.entries(s.parts).filter(([, p]) => p.kind === 'bulb' && watts(p) > 0.3);

/** Puts a part in a gap. The same part again turns a battery round, works a switch or changes a burnt bulb. */
export function touchGap(before: GridState, gap: Gap, kind: PartKind | 'remove'): GridState {
  const old = before.parts[gap], parts = { ...before.parts };
  if (old?.kind === 'switch' && kind !== 'remove') {
    parts[gap] = { ...old, shut: !old.shut };
    const s = solve({ ...before, parts }), was = lit(before), now = lit(s);
    if (old.shut && was.length >= 2 && now.length === was.length - 1) reach(s, 'switch');
    return s;
  }
  if (kind === 'remove') { if (!old) return before; delete parts[gap]; }
  else if (old?.kind !== kind) parts[gap] = place(kind);
  else if (old.broken || old.charge <= 0) parts[gap] = { ...place(kind), flipped: old.flipped };
  else if (kind === 'battery') parts[gap] = { ...old, flipped: !old.flipped };
  else return before;
  return solve({ ...before, parts });
}

export function runGrid(before: GridState, seconds: number): GridState {
  let s: GridState = { ...before, time: before.time + seconds, parts: {} };
  let again = false;
  for (const [gap, old] of Object.entries(before.parts)) {
    const p = { ...old, moved: old.moved + Math.sign(old.amps) * Math.min(3, Math.abs(old.amps)) * seconds * 0.9 };
    s.parts[gap as Gap] = p;
    if (p.broken) continue;
    if (p.kind === 'battery') {
      const had = p.charge;
      p.charge = Math.max(0, p.charge - (Math.abs(p.amps) * seconds) / 150);
      if (had > 0.08 !== p.charge > 0.08 || p.charge < 0.08) again = true;
      if (had > 0 && p.charge === 0) say(s, 'empty', '전지가 다 닳았어요. 같은 자리를 다시 누르면 새것으로 바뀌어요.');
    }
    const over = p.kind === 'battery' ? Math.abs(p.amps) / BATTERY_MOST : p.kind === 'bulb' ? watts(p) / BULB_MOST : 0;
    const was = p.strain;
    p.strain = Math.min(1, Math.max(0, p.strain + (over > 1 ? 0.35 * Math.min(2, over) : -0.3) * seconds));
    if (p.kind === 'battery' && was < 0.25 && p.strain >= 0.25) { say(s, 'short', `전지에서 ${Math.abs(p.amps).toFixed(0)} A가 쏟아져 나와 뜨거워지고 있어요. 합선이에요!`); reach(s, 'short'); }
    if (p.strain === 1) {
      p.broken = true; again = true;
      if (p.kind === 'bulb') { say(s, 'burn', '전구가 견디지 못하고 끊어졌어요. 같은 자리를 다시 누르면 새것으로 바뀌어요.'); reach(s, 'burn'); }
      else say(s, 'dead', '전지가 너무 뜨거워져 망가졌어요. 같은 자리를 다시 누르면 새것으로 바뀌어요.');
    }
  }
  if (again) s = solve(s);
  const on = lit(s).map(([, p]) => watts(p)), batteries = Object.values(s.parts).filter(p => p.kind === 'battery').length;
  if (on.length) reach(s, 'light');
  if (on.length >= 2 && on.every(w => w < FULL * 0.45)) reach(s, 'series');
  if (batteries === 1 && on.filter(w => w > FULL * 0.8).length >= 2) reach(s, 'parallel');
  return s;
}

export function gridNews(s: GridState): string {
  const all = Object.values(s.parts), on = lit(s), drawn = Math.max(0, ...all.filter(p => p.kind === 'battery').map(p => Math.abs(p.amps)));
  if (!all.some(p => p.kind === 'battery')) return '전류를 밀어 줄 전지가 없어요.';
  if (drawn === 0) return '길이 끊겨 있어서 전류가 흐르지 않아요.';
  if (on.length === 0) return `${drawn.toFixed(2)} A가 흐르고 있지만 켜질 만한 전구가 없어요.`;
  const bright = Math.max(...on.map(([, p]) => watts(p)));
  if (bright > BULB_MOST) return '전구가 너무 밝아요. 곧 타 버릴 것 같아요.';
  return `전지에서 ${drawn.toFixed(2)} A가 나와 전구 ${on.length}개를 ${bright > FULL * 0.8 ? '환하게' : '어둡게'} 켜고 있어요.`;
}
