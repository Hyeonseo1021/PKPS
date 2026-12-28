// A street where stalls sell apples. Nobody sets the market price: each stall raises its own when it sells out and lowers it
// when apples are left, each customer looks at a few stalls and takes the cheapest they can afford. A day lasts six seconds.
import { clamp, dice, reach, say, type LabGoal, type LabInfo, type LabState } from './simLab.ts';

export const STREET = { w: 40, h: 24 };
export const SPOTS = 14;
export const DAY = 6;
/** Apples a stall brings each day, and what the spot costs. */
export const APPLES = 8;
const RENT = 2400, CUSTOMERS = 90, SAVINGS = 12000, LOOK = 4, PACE = 13;

export interface Stall { spot: number; price: number; apples: number; cash: number; age: number; good: number }
export interface Customer { x: number; y: number; most: number; to: number | null; mood: 'coming' | 'happy' | 'dear' | 'empty' }
export type Rule = 'none' | 'cap' | 'tax';
export interface MarketSetting { purse: number; cost: number; rule: Rule }
export const START_MARKET: MarketSetting = { purse: 100, cost: 500, rule: 'none' };
export const CAP = 600, TAX = 500;

export interface MarketState extends LabState {
  seed: number; stalls: Stall[]; customers: Customer[]; due: number;
  today: { sold: number; dear: number; empty: number; spent: number };
  days: { price: number; sold: number; dear: number; empty: number; stalls: number; spread: number }[];
  /** What the price was before the last change of rule. */
  before: { price: number; rule: Rule; at: number } | null;
  /** What it was when there were many stalls. */
  busyPrice: number;
  closedByHand: number; opened: number;
}

export const MARKET_GOALS: LabGoal[] = [
  { id: 'settle', title: '제각각이던 값이 하나로 모이게 하기', hint: '아무도 값을 정해 주지 않아요. 며칠 지켜보세요.', learned: '다 팔리면 값을 올리고 남으면 내리는 가게가 모이면, 사려는 양과 팔려는 양이 맞는 값(균형 가격)으로 저절로 모인다.' },
  { id: 'enter', title: '장사가 잘되게 해서 새 가게 세 곳이 생기게 하기', hint: '손님의 주머니가 두둑해지면 무슨 일이 생길까요?', learned: '수요가 늘면 값이 오르고, 남는 돈을 보고 새 가게가 들어온다. 공급이 늘면 값은 다시 내려간다.' },
  { id: 'cap', title: '값을 묶어서 빈손으로 돌아가는 손님을 늘리기', hint: '정부가 값을 균형보다 낮게 묶으면 어떻게 될까요?', learned: '가격 상한이 균형 가격보다 낮으면 사려는 사람은 늘고 팔려는 사람은 줄어 물건이 모자란다.' },
  { id: 'mono', title: '가게를 하나만 남겨 값이 껑충 뛰게 하기', hint: '가게를 누르면 문을 닫아요.', learned: '경쟁하는 가게가 없으면 비싸도 살 사람은 그 가게에서 살 수밖에 없다. 값은 오르고 살 수 있는 사람은 줄어든다(독점).' },
  { id: 'tax', title: '세금을 매기고 누가 내는지 보기', hint: `사과 하나에 ${TAX}원을 매기고 값이 얼마나 오르는지 열흘 지켜보세요.`, learned: '가게에 매긴 세금도 값에 옮겨 가 손님이 함께 낸다. 하지만 값이 오르면 손님이 줄기 때문에 처음에는 전부 떠넘기지 못한다.' },
];
export const MARKET_SIM: LabInfo = { id: 'market', title: '시장', subject: '경제', goal: '사과를 파는 거리예요. 손님의 주머니, 재료값, 정부의 규칙을 바꾸면 값이 오르내리고, 가게가 생기고 문을 닫아요.' };

export const spotAt = (spot: number) => ({ x: 4 + (spot % 7) * 5.3, y: spot < 7 ? 4.5 : 19.5 });
export const meanPrice = (s: MarketState) => (s.stalls.length ? s.stalls.reduce((a, b) => a + b.price, 0) / s.stalls.length : 0);

export function newMarketState(seed = 17): MarketState {
  const s: MarketState = { time: 0, log: [], reached: [], seed, stalls: [], customers: [], due: 0, today: { sold: 0, dear: 0, empty: 0, spent: 0 }, days: [], before: null, busyPrice: 0, closedByHand: 0, opened: 0 };
  const rand = dice(s);
  s.stalls = [0, 2, 3, 5, 6, 8, 9, 11, 12].map(spot => ({ spot, price: Math.round((600 + rand() * 1100) / 10) * 10, apples: APPLES, cash: SAVINGS, age: 0, good: 0 }));
  return s;
}

/** Remembers where the price stood, to see later what a change did to it. */
export const changedMarket = (s: MarketState, old: MarketSetting): MarketState => ({ ...s, before: { price: s.days[s.days.length - 1]?.price ?? meanPrice(s), rule: old.rule, at: s.days.length } });
/** Shuts a stall. The first time, the price until then is what a lone stall's is compared with. */
export function closeStall(s: MarketState, spot: number): MarketState {
  if (!s.stalls.some(o => o.spot === spot)) return s;
  return { ...s, stalls: s.stalls.filter(o => o.spot !== spot), closedByHand: s.closedByHand + 1, busyPrice: s.closedByHand ? s.busyPrice : s.days[s.days.length - 1]?.price ?? meanPrice(s) };
}

export function runMarket(before: MarketState, set: MarketSetting, seconds: number): MarketState {
  const s: MarketState = { ...before, stalls: before.stalls.map(o => ({ ...o })), customers: before.customers.map(c => ({ ...c })), today: { ...before.today } };
  const rand = dice(s), day = Math.floor(s.time / DAY);
  s.time += seconds;
  for (s.due += (CUSTOMERS / DAY) * seconds; s.due >= 1; s.due--) s.customers.push({ x: -1, y: 10 + rand() * 4, most: (400 + rand() * 2000) * (set.purse / 100), to: choose(s, rand), mood: 'coming' });

  for (const c of s.customers) {
    const stall = c.to === null ? undefined : s.stalls.find(o => o.spot === c.to), goal = c.mood === 'coming' && c.to !== null ? { x: spotAt(c.to).x, y: c.to < 7 ? 7.6 : 16.4 } : { x: STREET.w + 2, y: 12 };
    const dx = goal.x - c.x, dy = goal.y - c.y, d = Math.hypot(dx, dy), go = PACE * seconds;
    if (d > go) { c.x += (dx / d) * go; c.y += (dy / d) * go; continue; }
    c.x = goal.x; c.y = goal.y;
    if (c.mood !== 'coming') continue;
    if (!stall || stall.apples === 0) {
      // Sold out: on to another that still has some.
      const other = choose(s, rand);
      if (other !== null) c.to = other; else { c.mood = 'empty'; s.today.empty++; }
    } else if (stall.price > c.most) { c.mood = 'dear'; s.today.dear++; }
    else { stall.apples--; stall.cash += stall.price - (set.rule === 'tax' ? TAX : 0); c.mood = 'happy'; s.today.sold++; s.today.spent += stall.price; }
  }
  s.customers = s.customers.filter(c => c.x < STREET.w + 1.5);
  if (Math.floor(s.time / DAY) > day) evening(s, set, rand);
  return s;
}

/** Looks at a few stalls that still have apples and picks the cheapest. */
function choose(s: MarketState, rand: () => number): number | null {
  const open = s.stalls.filter(o => o.apples > 0);
  let best: Stall | null = null;
  for (let i = 0; i < LOOK && open.length; i++) { const o = open.splice(Math.floor(rand() * open.length), 1)[0]; if (!best || o.price < best.price) best = o; }
  return best?.spot ?? null;
}

function evening(s: MarketState, set: MarketSetting, rand: () => number) {
  const { sold, dear, empty, spent } = s.today, prices = s.stalls.map(o => o.price), mean = meanPrice(s);
  s.days = [...s.days.slice(-59), { price: sold ? spent / sold : mean, sold, dear, empty, stalls: s.stalls.length, spread: mean ? Math.sqrt(prices.reduce((a, p) => a + (p - mean) ** 2, 0) / prices.length) / mean : 0 }];
  s.today = { sold: 0, dear: 0, empty: 0, spent: 0 };
  const tax = set.rule === 'tax' ? TAX : 0;
  for (const o of [...s.stalls]) {
    const left = o.apples / APPLES;
    o.cash = Math.min(SAVINGS * 2, o.cash - APPLES * set.cost - RENT);
    const earned = (APPLES - o.apples) * (o.price - tax) - APPLES * set.cost - RENT;
    o.good = earned > 0.12 * (APPLES * set.cost + RENT) ? o.good + 1 : 0;
    o.age++;
    if (o.cash < 0) { s.stalls = s.stalls.filter(p => p !== o); say(s, 'close', '남는 것이 없어 가게 하나가 문을 닫았어요.'); continue; }
    o.price *= left === 0 ? 1.03 + rand() * 0.015 : 1 - 0.13 * left;
    o.price = clamp(Math.round(o.price / 10) * 10, 100, set.rule === 'cap' ? CAP : 9900);
    o.apples = APPLES;
  }
  // An empty street does not stay empty: someone tries again, asking enough to live on.
  if (!s.stalls.length && s.closedByHand === 0) {
    s.stalls.push({ spot: Math.floor(rand() * SPOTS), price: clamp(Math.round((set.cost * 1.8 + tax) / 10) * 10, 100, set.rule === 'cap' ? CAP : 9900), apples: APPLES, cash: SAVINGS, age: 0, good: 0 });
    say(s, 'open', '빈 거리에 누군가 다시 가게를 열었어요.');
  }
  // Others see the good business and open next door, at about the going price.
  const doing = s.stalls.filter(o => o.good >= 3).length;
  if (s.stalls.length < SPOTS && doing > s.stalls.length * 0.5 && s.closedByHand === 0) {
    const free = Array.from({ length: SPOTS }, (_, i) => i).filter(i => !s.stalls.some(o => o.spot === i)), spot = free[Math.floor(rand() * free.length)];
    s.stalls.push({ spot, price: Math.round(meanPrice(s) / 10) * 10, apples: APPLES, cash: SAVINGS, age: 0, good: 0 });
    if (set.purse > 110) s.opened++;
    say(s, 'open', '장사가 잘되는 것을 보고 새 가게가 문을 열었어요.');
  }
  const last = s.days.slice(-4), now = s.days[s.days.length - 1];
  if (s.days.length >= 6 && last.every(d => d.spread < 0.09)) { if (!s.reached.includes('settle')) say(s, 'settle', `가게들의 값이 ${Math.round(now.price / 10) * 10}원쯤으로 모였어요.`); reach(s, 'settle'); }
  if (s.opened >= 3) reach(s, 'enter');
  const short = (d: typeof now) => d.empty > 0.25 * (d.sold + d.dear + d.empty);
  if (set.rule === 'cap' && last.length > 2 && last.slice(-3).every(short)) { if (!s.reached.includes('cap')) say(s, 'cap', '값은 싸졌지만 사과가 일찍 동나서 빈손으로 돌아가는 손님이 많아요.'); reach(s, 'cap'); }
  if (s.stalls.length === 1 && s.closedByHand > 0 && now.price > 1.5 * s.busyPrice) { if (!s.reached.includes('mono')) say(s, 'mono', '하나 남은 가게가 값을 크게 올렸어요. 살 곳이 여기뿐이라서요.'); reach(s, 'mono'); }
  if (set.rule === 'tax' && s.before?.rule === 'none' && s.days.length - s.before.at === 10) {
    const share = clamp((now.price - s.before.price) / TAX, 0, 1);
    say(s, 'tax', `세금 ${TAX}원 가운데 손님이 ${Math.round(share * 10) * 50}원, 가게가 ${TAX - Math.round(share * 10) * 50}원쯤 내고 있어요.`); reach(s, 'tax');
  }
}

export function marketNews(s: MarketState): string {
  const now = s.days[s.days.length - 1], past = s.days[Math.max(0, s.days.length - 5)];
  if (!s.stalls.length) return '파는 곳이 하나도 없어요.';
  if (!now) return '가게마다 값이 달라요. 손님은 몇 군데를 보고 가장 싼 곳으로 가요.';
  if (now.empty > 0.2 * (now.sold + now.empty + now.dear)) return '사과가 모자라요. 다 팔린 가게는 내일 값을 올릴 거예요.';
  if (now.price > past.price * 1.06) return '사려는 사람이 많아 값이 오르고 있어요.';
  if (now.price < past.price * 0.94) return '사과가 남아서 값이 내려가고 있어요.';
  return '사려는 양과 팔려는 양이 얼추 맞아 값이 잔잔해요.';
}
