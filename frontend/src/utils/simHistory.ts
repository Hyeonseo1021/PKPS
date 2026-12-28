// A land where people settle. No age or empire is written down: villages grow on what the soil gives, send people out when it gets
// crowded, trade, pass on what they find out, wear out their fields and fight over food. One second is twenty years.
import { clamp, dice, reach, say, type LabGoal, type LabInfo, type LabState } from './simLab.ts';

export const LAND = { w: 40, h: 24 };
export type Ground = 'plain' | 'river' | 'hill' | 'dry' | 'sea';
export type Skill = 'tools' | 'canals' | 'writing' | 'bronze' | 'iron';
/** In the order they can be found out. */
export const SKILLS: Record<Skill, string> = { tools: '농기구', canals: '물길', writing: '문자', bronze: '청동기', iron: '철기' };
const ORDER = Object.keys(SKILLS) as Skill[];
export interface Town { id: number; x: number; y: number; people: number; store: number; skills: Skill[]; realm: number; fed: number; quiet: number; born: number }
export interface HistorySetting { rain: number }
export const START_HISTORY: HistorySetting = { rain: 100 };
export type Tool = 'settle' | 'river' | 'hill' | 'plain';

export interface HistoryState extends LabState {
  seed: number; nextId: number; ground: Ground[]; soil: number[]; towns: Town[];
  /** Pairs of towns that trade. */
  roads: [number, number][];
  fights: { x: number; y: number; fx: number; fy: number; at: number }[];
  /** Whether a settlement was ever placed. */
  begun: boolean;
  /** The most people there have been since the land was last nearly empty. */
  peak: number; cityOnce: boolean; slow: number;
  history: { people: number; towns: number }[]; historyAt: number;
}

export const HISTORY_GOALS: LabGoal[] = [
  { id: 'city', title: '마을을 도시로 키우기', hint: '어디에 자리를 잡아야 먹을 것이 넉넉할까요?', learned: '농사로 식량이 남으면 농사를 짓지 않아도 되는 사람이 생긴다. 그래서 첫 도시들은 물과 기름진 흙이 있는 큰 강가에서 생겨났다.' },
  { id: 'pass', title: '한 곳의 발명이 다른 나라로 퍼지게 하기', hint: '떨어진 두 곳에 따로 사람을 정착시키고 서로 만날 때까지 기다려 보세요.', learned: '새 기술은 대부분 스스로 찾아낸 것이 아니라 교역으로 만난 이웃에게서 배운 것이다. 그래서 오가는 길목에 있던 곳이 빨리 발전했다.' },
  { id: 'apart', title: '산으로 갈라 한쪽만 뒤처지게 하기', hint: '산은 오가는 길을 막아요. 두 나라의 기술이 두 가지 넘게 벌어져야 해요.', learned: '똑같은 사람들이라도 이웃과 끊어지면 발전이 느리다. 앞서고 뒤선 까닭은 사람이 아니라 땅의 생김새에 있는 경우가 많다.' },
  { id: 'realm', title: '마을 다섯을 다스리는 나라 만들기', hint: '한 마을이 자라 새 마을을 내보내거나 이웃을 차지하면 나라가 커져요.', learned: '사람이 늘면 새 땅으로 나가고, 땅이 모자라면 이웃과 다툰다. 식량이 많고 기술이 앞선 쪽이 이웃을 거느리며 나라가 커진다.' },
  { id: 'fall', title: '번성하던 땅을 무너뜨리기', hint: '도시가 생긴 뒤에 비를 줄이면 어떻게 될까요? 사람이 절반 아래로 줄어야 해요.', learned: '사람이 한껏 늘어난 뒤에는 작은 가뭄에도 식량이 모자란다. 가뭄, 지친 땅, 다툼이 겹치면 큰 문명도 무너졌다.' },
];
export const HISTORY_SIM: LabInfo = { id: 'history', title: '문명', goal: '빈 땅에 사람을 정착시키고 수천 년을 지켜보세요. 강과 산을 옮기고 비를 바꾸면 역사가 다르게 흘러가요.' };

export const YEARS = 20;
export const CITY = 900;
const REACH = 2.3, MEET = 8.5, cell = (x: number, y: number) => Math.floor(y) * LAND.w + Math.floor(x), inside = (x: number, y: number) => x >= 0 && y >= 0 && x < LAND.w && y < LAND.h;
const RICH: Record<Ground, number> = { plain: 0.5, river: 1.7, hill: 0.12, dry: 0.06, sea: 0.15 };

export function newHistoryState(seed = 3): HistoryState {
  const s: HistoryState = { time: 0, log: [], reached: [], seed, nextId: 1, ground: [], soil: [], towns: [], roads: [], fights: [], begun: false, peak: 0, cityOnce: false, slow: 0, history: [], historyAt: 0 };
  const rand = dice(s); for (let i = 0; i < 5; i++) rand();
  const a = rand() * 6, b = rand() * 6, turn = rand() * 6;
  for (let y = 0; y < LAND.h; y++) for (let x = 0; x < LAND.w; x++) {
    const coast = 33.5 + 2.2 * Math.sin(y * 0.35 + a) + 1.2 * Math.sin(y * 0.8 + b), rough = Math.sin(x * 0.42 + a) + Math.sin(y * 0.5 + b) + Math.sin((x + y) * 0.27 + turn);
    s.ground.push(x > coast ? 'sea' : rough > 1.75 ? 'hill' : rough < -1.5 ? 'dry' : 'plain');
  }
  // Two rivers from the west to the sea.
  for (const [start, sway] of [[6, a], [17, b]]) for (let x = 0; x < LAND.w; x += 0.5) {
    const y = start + 2 * Math.sin(x * 0.22 + sway) + 0.8 * Math.sin(x * 0.6 + turn), i = cell(x, clamp(y, 0, LAND.h - 1));
    if (s.ground[i] !== 'sea') s.ground[i] = 'river';
  }
  s.soil = s.ground.map(() => 1);
  return s;
}

const copy = (s: HistoryState): HistoryState => ({ ...s, ground: [...s.ground], soil: [...s.soil], towns: s.towns.map(t => ({ ...t, skills: [...t.skills] })), fights: [...s.fights] });

/** Settles people on a spot, or changes the ground there. */
export function touchLand(before: HistoryState, tool: Tool, x: number, y: number): HistoryState {
  if (!inside(x, y)) return before;
  const here = before.ground[cell(x, y)];
  if (tool === 'settle') {
    if (here === 'sea' || before.towns.some(t => Math.hypot(t.x - x, t.y - y) < 2)) return before;
    const s = copy(before), id = s.nextId++;
    s.towns.push({ id, x, y, people: 80, store: 60, skills: [], realm: id, fed: 1, quiet: 0, born: s.time }); s.begun = true;
    return s;
  }
  const s = copy(before);
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    if (!inside(x + dx, y + dy) || (tool === 'river' && (dx || dy))) continue;
    const i = cell(x + dx, y + dy);
    if (s.ground[i] !== 'sea') { s.ground[i] = tool; s.soil[i] = 1; }
  }
  return s;
}

const total = (s: HistoryState) => s.towns.reduce((sum, t) => sum + t.people, 0);
/** Whether one can walk from one place to another: mountains are in the way when they fill the path. */
function open(s: HistoryState, a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  const d = Math.hypot(a.x - b.x, a.y - b.y), steps = Math.ceil(d * 2);
  let steep = 0;
  for (let i = 1; i < steps; i++) if (s.ground[cell(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps)] === 'hill') steep++;
  return steep < 3;
}
function around(x: number, y: number, r: number, visit: (i: number, cx: number, cy: number) => void) {
  for (let cy = Math.max(0, Math.floor(y - r)); cy <= Math.min(LAND.h - 1, y + r); cy++) for (let cx = Math.max(0, Math.floor(x - r)); cx <= Math.min(LAND.w - 1, x + r); cx++) if (Math.hypot(cx + 0.5 - x, cy + 0.5 - y) <= r) visit(cy * LAND.w + cx, cx, cy);
}
const wet = (g: Ground, rain: number, canals: boolean) => (g === 'river' ? 0.45 + 0.55 * clamp(rain, 0, 1.2) : g === 'sea' ? 1 : clamp(rain, 0, 1.3) ** 1.3 * (canals ? 1.1 : 1));

/** Time goes on in steps of a year or more. */
export function runHistory(before: HistoryState, setting: HistorySetting, seconds: number): HistoryState {
  const s = copy(before);
  s.time += seconds; s.slow += seconds;
  // Ten steps a second are plenty for a land that changes over centuries.
  while (s.slow >= 0.1) { s.slow -= 0.1; year(s, setting, 0.1 * YEARS); }
  s.fights = s.fights.filter(f => s.time - f.at < 1.2);
  if (s.time - s.historyAt >= 0.5) { s.historyAt = s.time; s.history = [...s.history.slice(-159), { people: total(s), towns: s.towns.length }]; }
  return s;
}

function year(s: HistoryState, set: HistorySetting, years: number) {
  const rand = dice(s), rain = set.rain / 100;
  // Fields are shared between the towns that can reach them.
  const claims = new Uint8Array(s.ground.length);
  for (const t of s.towns) around(t.x, t.y, REACH + (t.people > CITY ? 1 : 0), i => { claims[i]++; });
  const used = new Float32Array(s.ground.length);
  for (const t of s.towns) {
    const has = (k: Skill) => t.skills.includes(k), fields: [number, number][] = [];
    let could = 0;
    around(t.x, t.y, REACH + (t.people > CITY ? 1 : 0), i => { const g = s.ground[i], v = (RICH[g] * wet(g, rain, has('canals')) * s.soil[i]) / claims[i]; fields.push([i, v]); could += v; });
    const craft = 72 * (1 + (has('tools') ? 0.35 : 0) + (has('canals') ? 0.35 : 0) + (has('bronze') ? 0.2 : 0) + (has('iron') ? 0.5 : 0));
    // More hands get more from the same fields, but less and less.
    const most = could * craft, food = most * (1 - Math.exp((-1.6 * t.people) / Math.max(1, most)));
    const worked = most > 0 ? food / most : 0;
    for (const [i] of fields) used[i] += worked / claims[i];
    t.store = clamp(t.store + (food - t.people) * 0.1 * years, 0, t.people * 1.5 + 50);
    t.fed = t.store > 0 ? Math.max(food / t.people, 0.98) : food / t.people;
    t.people *= 1 + clamp((t.fed - 0.97) * 0.05, -0.03, 0.009) * years;
    t.quiet = Math.max(0, t.quiet - years);
  }
  // Worn fields recover slowly, but a river brings new soil with every flood.
  for (let i = 0; i < s.soil.length; i++) s.soil[i] = clamp(s.soil[i] + years * ((s.ground[i] === 'river' ? 0.02 * rain : 0.0035 * rain) * (1 - s.soil[i]) - 0.0016 * used[i]), 0.25, 1);
  for (const t of s.towns.filter(t => t.people < 20)) if (s.time - t.born > 1) say(s, 'gone', '먹을 것이 없어 마을 하나가 버려졌어요.');
  s.towns = s.towns.filter(t => t.people >= 20);
  part(s, rand, years); meet(s); learn(s, rand, years); leave(s, rand, years); fight(s, rand, years); judge(s);
}

function meet(s: HistoryState) {
  s.roads = [];
  s.towns.forEach((a, i) => s.towns.slice(i + 1).forEach(b => { if (Math.hypot(a.x - b.x, a.y - b.y) < MEET + (a.people > CITY || b.people > CITY ? 2.5 : 0) && open(s, a, b)) s.roads.push([a.id, b.id]); }));
}

function learn(s: HistoryState, rand: () => number, years: number) {
  for (const t of s.towns) {
    const next = ORDER.find(k => !t.skills.includes(k));
    // Those whom the fields can spare have time for other things.
    if (next && t.fed > 0.95 && rand() < (Math.max(0, t.people - 250) / 4e5) * years * (t.skills.includes('writing') ? 1.6 : 1)) {
      if (!s.towns.some(o => o.skills.includes(next))) say(s, 'found', `한 마을이 ${SKILLS[next]}${next === 'writing' || next === 'bronze' || next === 'iron' || next === 'tools' ? '를' : '을'} 처음 쓰기 시작했어요.`);
      t.skills.push(next);
    }
  }
  for (const [i, j] of s.roads) {
    const a = s.towns.find(t => t.id === i)!, b = s.towns.find(t => t.id === j)!;
    for (const [from, to] of [[a, b], [b, a]]) {
      const news = ORDER.find(k => from.skills.includes(k) && !to.skills.includes(k));
      if (!news || rand() > 0.006 * years) continue;
      to.skills.push(news);
      if (from.realm !== to.realm) { if (!s.reached.includes('pass')) say(s, 'pass', `길을 따라 ${SKILLS[news]}${'이/가'} 이웃 나라로 퍼졌어요.`.replace('이/가', news === 'canals' ? '이' : '가')); reach(s, 'pass'); }
    }
  }
}

/** A crowded town sends people to the best free place nearby. */
function leave(s: HistoryState, rand: () => number, years: number) {
  for (const t of [...s.towns]) {
    if (s.towns.length >= 40 || t.people < (t.fed < 1 ? 330 : 600) || rand() > 0.012 * years) continue;
    let best: { x: number; y: number; v: number } | null = null;
    for (let i = 0; i < 24; i++) {
      const turn = rand() * 6.283, d = 4.3 + rand() * 4, x = t.x + Math.cos(turn) * d, y = t.y + Math.sin(turn) * d;
      if (!inside(x, y) || s.ground[cell(x, y)] === 'sea' || s.towns.some(o => Math.hypot(o.x - x, o.y - y) < 4.2) || !open(s, t, { x, y })) continue;
      let v = 0; around(x, y, REACH, j => { v += RICH[s.ground[j]] * s.soil[j]; });
      if (!best || v > best.v) best = { x, y, v };
    }
    if (!best || best.v < 4.5) continue;
    t.people -= 90;
    s.towns.push({ id: s.nextId++, x: best.x, y: best.y, people: 90, store: 70, skills: [...t.skills], realm: t.realm, fed: 1, quiet: 40, born: s.time });
  }
}

/** Hungry places far from the first town of a large realm go their own way. */
function part(s: HistoryState, rand: () => number, years: number) {
  for (const t of s.towns) {
    const same = s.towns.filter(o => o.realm === t.realm);
    if (same.length < 6 || t.fed >= 1 || rand() > 0.0006 * years) continue;
    const seat = same.find(o => o.id === t.realm) ?? same.reduce((a, b) => (b.people > a.people ? b : a));
    if (Math.hypot(seat.x - t.x, seat.y - t.y) < 9) continue;
    const id = s.nextId++;
    for (const o of same) if (o !== seat && Math.hypot(o.x - t.x, o.y - t.y) < 5) { o.realm = id; o.quiet = 60; }
    say(s, 'part', '굶주린 먼 마을들이 따로 나라를 세웠어요.');
  }
}

const might = (t: Town) => t.people * (1 + (t.skills.includes('bronze') ? 0.5 : 0) + (t.skills.includes('iron') ? 0.8 : 0));
function fight(s: HistoryState, rand: () => number, years: number) {
  for (const [i, j] of s.roads) {
    const a = s.towns.find(t => t.id === i)!, b = s.towns.find(t => t.id === j)!;
    if (a.realm === b.realm || a.quiet > 0 || b.quiet > 0) continue;
    // The hungry one starts it, when it is the stronger; a far stronger one needs less of a reason.
    const [from, to] = might(a) > might(b) ? [a, b] : [b, a], odds = might(from) / might(to);
    const wish = (from.fed < 1 ? 0.01 : 0.0012) * (odds > 1.4 ? 1 : 0.15);
    if (rand() > wish * years) continue;
    const wins = rand() < odds / (odds + 0.6);
    s.fights.push({ x: to.x, y: to.y, fx: from.x, fy: from.y, at: s.time });
    from.people *= wins ? 0.93 : 0.82; to.people *= wins ? 0.75 : 0.92; from.quiet = 60; to.quiet = 60;
    if (!wins) { say(s, 'held', '쳐들어온 이웃을 막아 냈어요.'); continue; }
    from.store += to.store * 0.6; to.store *= 0.4;
    const lost = to.realm; to.realm = from.realm;
    if (!s.log.some(l => l.id === 'war' && s.time - l.at < 8)) say(s, 'war', s.towns.some(t => t.realm === lost) ? '힘센 나라가 이웃 마을을 차지했어요.' : '작은 나라 하나가 이웃에게 넘어갔어요.');
  }
}

function judge(s: HistoryState) {
  const first = (id: string, text: string) => { if (!s.reached.includes(id)) say(s, id, text); reach(s, id); };
  const people = total(s);
  if (s.towns.some(t => t.people >= CITY)) { s.cityOnce = true; first('city', '식량이 넉넉해서 농사를 짓지 않는 사람들이 모였어요. 도시가 생겼어요.'); }
  const realms = new Map<number, Town[]>();
  for (const t of s.towns) realms.set(t.realm, [...(realms.get(t.realm) ?? []), t]);
  if ([...realms.values()].some(r => r.length >= 5)) first('realm', '한 나라가 마을 다섯을 다스리게 됐어요.');
  if (realms.size >= 2) {
    const known = [...realms].map(([id, r]) => ({ id, n: Math.max(...r.map(t => t.skills.length)), old: Math.min(...r.map(t => t.born)) })).filter(r => s.time - r.old > 40).sort((p, q) => q.n - p.n);
    const last = known[known.length - 1];
    if (known.length >= 2 && known[0].n - last.n >= 2) {
      const met = s.roads.some(([i, j]) => { const a = s.towns.find(t => t.id === i)!, b = s.towns.find(t => t.id === j)!; return (a.realm === last.id) !== (b.realm === last.id); });
      if (!met) first('apart', '산과 거리에 막혀 이웃과 만나지 못한 나라가 크게 뒤처졌어요.');
    }
  }
  s.peak = Math.max(s.peak, people);
  if (s.cityOnce && people < s.peak * 0.5) { first('fall', '먹을 것이 모자라 사람이 절반 아래로 줄었어요. 번성하던 땅이 무너졌어요.'); s.peak = people; s.cityOnce = false; }
}

export const people = total;
export const realms = (s: HistoryState) => new Set(s.towns.map(t => t.realm)).size;
export const skillsOf = (s: HistoryState) => ORDER.filter(k => s.towns.some(t => t.skills.includes(k)));
export function historyNews(s: HistoryState): string {
  if (!s.begun) return '';
  if (!s.towns.length) return '아무도 살지 않는 땅이 됐어요.';
  const hungry = s.towns.filter(t => t.fed < 0.97).length;
  if (hungry > s.towns.length / 2) return '곳곳에서 식량이 모자라요.';
  if (s.towns.every(t => t.people < 200)) return '아직은 하루하루 먹을 것을 구하기 바빠요.';
  if (hungry) return '사람이 땅이 먹일 수 있는 만큼 늘어 몇 곳은 굶주려요.';
  return '식량이 남아 사람이 늘고 있어요.';
}
