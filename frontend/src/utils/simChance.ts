// Balls falling through pins. Each pin is one coin toss and nothing more: the bell, its place and its width are not drawn
// from a formula but pile up by themselves. Pins can be set to always send a ball one way.
import { clamp, dice, reach, say, type LabGoal, type LabInfo, type LabState } from './simLab.ts';

export const ROWS = 12;
export type Pin = 'coin' | 'left' | 'right';
export interface ChanceSetting { right: number }
export const START_CHANCE: ChanceSetting = { right: 50 };
/** `from` and `to` count how often it went right so far, before and after the pin of this row. */
export interface Ball { id: number; row: number; from: number; to: number; k: number }

export interface ChanceState extends LabState {
  seed: number; nextId: number; balls: Ball[]; waiting: number; due: number;
  bins: number[]; landed: number;
  /** Pins that are not a toss, by `row,place`. */
  set: Record<string, Pin>;
  /** The tilt while these balls fell, or null once it changed in between. */
  tilt: number | null;
}

export const CHANCE_GOALS: LabGoal[] = [
  { id: 'few', title: '공 열 개로 고르지 않은 모양 보기', hint: '공을 열 개만 떨어뜨려 보세요. 다시 하면 또 달라요.', learned: '몇 번 해 보지 않으면 결과는 들쭉날쭉하다. 적은 수의 결과로 전체를 짐작하면 틀리기 쉽다.' },
  { id: 'bell', title: '공을 많이 떨어뜨려 종 모양 만들기', hint: '공마다 좌우를 우연히 정하는데도 300개쯤 쌓이면 어떻게 될까요?', learned: '우연이 여러 번 겹쳐 더해지면 가운데가 높은 종 모양(정규 분포에 가까운 모양)이 된다. 많이 할수록 모양이 이론에 가까워진다(큰 수의 법칙).' },
  { id: 'lean', title: '산봉우리를 옆으로 옮기기', hint: '오른쪽으로 갈 확률을 바꾸고 많이 떨어뜨려 보세요.', learned: '봉우리는 (던진 횟수) × (확률)인 곳, 곧 기댓값에 생긴다. 확률이 한쪽으로 치우쳐도 하나하나의 공이 어디로 갈지는 여전히 알 수 없다.' },
  { id: 'edge', title: '가장 바깥 칸에 공 넣기', hint: `확률이 반반이면 ${2 ** ROWS}개에 하나꼴이에요. 핀은 건드리지 않고요.`, learned: `한쪽으로만 ${ROWS}번 가야 하므로 확률은 ½을 ${ROWS}번 곱한 1/${2 ** ROWS}이다. 드문 일도 여러 번 하면 언젠가 일어난다.` },
  { id: 'two', title: '봉우리 두 개 만들기', hint: '핀을 바꾸면 공을 늘 한쪽으로만 보내요. 위쪽에서 왼쪽 무리와 오른쪽 무리로 갈라 볼까요?', learned: '서로 다른 두 무리가 섞이면 봉우리가 둘이 된다. 이때 평균은 공이 거의 없는 골짜기를 가리켜서, 평균만 보면 잘못 알게 된다.' },
];
export const CHANCE_SIM: LabInfo = { id: 'chance', title: '확률', goal: '핀 사이로 공을 떨어뜨려 보세요. 핀에서는 동전을 던지듯 좌우가 정해질 뿐인데, 많이 쌓이면 모양이 나타나요.' };

export const newChanceState = (seed = 5): ChanceState => ({ time: 0, log: [], reached: [], seed, nextId: 1, balls: [], waiting: 0, due: 0, bins: Array(ROWS + 1).fill(0), landed: 0, set: {}, tilt: null });

export function pour(before: ChanceState, setting: ChanceSetting, count: number): ChanceState {
  const empty = before.landed === 0 && before.balls.length === 0 && before.waiting === 0;
  return { ...before, waiting: Math.min(5000, before.waiting + count), tilt: empty || before.tilt === setting.right ? setting.right : null };
}
/** Empties the bins and leaves the pins. */
export const sweep = (s: ChanceState): ChanceState => ({ ...s, balls: [], waiting: 0, bins: Array(ROWS + 1).fill(0), landed: 0, tilt: null });

export function setPin(before: ChanceState, row: number, place: number, pin: Pin): ChanceState {
  if (row < 0 || row >= ROWS || place < 0 || place > row) return before;
  const key = `${row},${place}`, set = { ...before.set };
  if ((set[key] ?? 'coin') === pin) return before;
  if (pin === 'coin') delete set[key]; else set[key] = pin;
  // What has piled up came from other pins.
  return { ...sweep(before), set };
}

export const average = (s: ChanceState) => (s.landed ? s.bins.reduce((sum, n, i) => sum + n * i, 0) / s.landed : 0);
/** The share of balls each bin should get, from the pins as they are. */
export function expected(s: ChanceState, right: number): number[] {
  let at = [1];
  for (let row = 0; row < ROWS; row++) {
    const next = Array(row + 2).fill(0);
    at.forEach((share, i) => { const pin = s.set[`${row},${i}`], p = pin === 'left' ? 0 : pin === 'right' ? 1 : right / 100; next[i] += share * (1 - p); next[i + 1] += share * p; });
    at = next;
  }
  return at;
}

const PER_ROW = 0.13;
export function runChance(before: ChanceState, setting: ChanceSetting, seconds: number): ChanceState {
  const s = { ...before, time: before.time + seconds, balls: before.balls.map(b => ({ ...b })), bins: [...before.bins] };
  if (s.balls.length + s.waiting > 0 && s.tilt !== setting.right) s.tilt = null;
  const rand = dice(s), toss = (row: number, place: number) => { const pin = s.set[`${row},${place}`]; return pin ? pin === 'right' : rand() * 100 < setting.right; };
  // A big heap pours faster, so that it doesn't take minutes.
  for (s.due = s.waiting ? s.due + seconds * clamp(s.waiting / 4, 6, 150) : 0; s.due >= 1 && s.waiting > 0; s.due--) { s.waiting--; s.balls.push({ id: s.nextId++, row: 0, from: 0, to: 0, k: -0.6 * rand() }); }
  const landed: number[] = [];
  for (const b of s.balls) {
    for (b.k += seconds / PER_ROW; b.k >= 1; b.k--) {
      if (b.row === ROWS) { landed.push(b.id); s.bins[b.to]++; s.landed++; if (s.landed === 10 && s.waiting === 0) few(s); break; }
      b.from = b.to; if (toss(b.row, b.from)) b.to++;
      b.row++;
    }
  }
  if (landed.length) { s.balls = s.balls.filter(b => !landed.includes(b.id)); judge(s, setting); }
  return s;
}

function few(s: ChanceState) {
  if (!s.reached.includes('few')) say(s, 'few', '열 개로는 모양이 고르지 않아요. 더 많이 떨어뜨려 보세요.');
  reach(s, 'few');
}
/** Hills of the pile: high places with a real dip in between. */
export function hills(bins: number[]): number[] {
  const top = Math.max(...bins), found: number[] = [];
  bins.forEach((n, i) => {
    if (n < top * 0.4 || n === 0) return;
    const last = found[found.length - 1];
    if (last === undefined) { found.push(i); return; }
    if (Math.min(...bins.slice(last, i + 1)) < Math.min(n, bins[last]) * 0.75) found.push(i); else if (n > bins[last]) found[found.length - 1] = i;
  });
  return found;
}
function judge(s: ChanceState, setting: ChanceSetting) {
  const plain = Object.keys(s.set).length === 0, first = (id: string, text: string) => { if (!s.reached.includes(id)) say(s, id, text); reach(s, id); };
  if (plain && s.tilt !== null && (s.bins[0] > 0 || s.bins[ROWS] > 0) && s.tilt >= 40 && s.tilt <= 60) first('edge', `${s.landed}개째에 공 하나가 끝까지 한쪽으로만 갔어요.`);
  if (s.landed < 300) return;
  const peak = s.bins.indexOf(Math.max(...s.bins));
  if (plain && s.tilt !== null) {
    const should = expected(s, setting.right), off = s.bins.reduce((sum, n, i) => sum + Math.abs(n / s.landed - should[i]), 0) / 2;
    if (off < 0.09 && s.tilt === 50) first('bell', '하나하나는 우연인데 가운데가 높은 종 모양이 됐어요.');
    if (off < 0.12 && Math.abs(peak - ROWS / 2) >= 2) first('lean', `봉우리가 ${peak}번 칸으로 옮겨 갔어요. ${ROWS} × ${setting.right}%는 ${((ROWS * setting.right) / 100).toFixed(1)}이에요.`);
  }
  if (!plain && hills(s.bins).length >= 2) first('two', `봉우리가 둘로 갈라졌어요. 평균은 ${average(s).toFixed(1)}번 칸인데 그곳에는 공이 적어요.`);
}

export function chanceNews(s: ChanceState): string {
  if (s.landed === 0) return s.balls.length + s.waiting ? '핀에 닿을 때마다 왼쪽이나 오른쪽으로 가요.' : '';
  if (s.landed < 40) return `${s.landed}개가 쌓였어요. 아직은 우연이 모양을 정해요.`;
  return `${s.landed.toLocaleString()}개의 평균은 ${average(s).toFixed(1)}번 칸이에요.`;
}
