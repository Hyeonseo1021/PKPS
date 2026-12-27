// A piece of land that lives: grass grows, rabbits eat it, foxes eat rabbits, each animal on its own.
// Nothing sets how many there are. Booms, crashes, extinction and a changing coat come out of who eats, breeds and dies.
// One second is one day, and lives are far shorter than real ones so that generations can be watched.

export const LAND = { w: 40, h: 24 };
export type Kind = 'rabbit' | 'fox';
/** coat: 0 is brown, 1 is white. Young ones take after their parent, give or take a little. */
export interface Animal { id: number; kind: Kind; x: number; y: number; energy: number; age: number; coat: number; heading: number }
export interface Climate { rain: number; temp: number }

export type EcoEventId = 'crash' | 'rabbits-gone' | 'foxes-gone' | 'snow' | 'thaw' | 'bare' | 'white';
export type EcoGoalId = 'balance' | 'crash' | 'foxless' | 'chain' | 'white';
export interface EcoLine { at: number; id: EcoEventId; text: string }

export interface EcoState {
  time: number;
  seed: number;
  nextId: number;
  /** 0 is bare ground, 1 is as tall as it gets. */
  grass: number[];
  animals: Animal[];
  /** 0 is none, 1 is all white. */
  snow: number;
  history: { at: number; grass: number; rabbits: number; foxes: number }[];
  log: EcoLine[];
  /** The most rabbits since they last crashed. */
  peak: number;
  /** For how many days both kinds have lived together. */
  together: number;
  /** For how many days there has been almost no rain. */
  dry: number;
  reached: EcoGoalId[];
}

export const START_CLIMATE: Climate = { rain: 50, temp: 18 };
export const BALANCE_DAYS = 120;
const HISTORY_DAYS = 120;
const MOST = { rabbit: 700, fox: 160 };

const RABBIT = { burn: 0.09, bite: 1.05, gain: 0.54, breed: 0.84, walk: 3.2, flee: 3.4, sight: 2.7, life: 45 };
const FOX = { burn: 0.048, gain: 0.386, breed: 0.99, full: 0.76, walk: 2, chase: 3.7, sight: 5.9, life: 70 };

export const ECO_GOALS: { id: EcoGoalId; title: string; hint: string; learned: string }[] = [
  { id: 'balance', title: `토끼와 여우를 ${BALANCE_DAYS}일 동안 함께 살리기`, hint: '여우가 너무 많아도, 풀이 너무 적어도 무너져요.',
    learned: '먹이가 늘면 포식자가 뒤따라 늘고, 포식자가 늘면 먹이가 줄어 포식자도 다시 준다. 두 수는 멈춰 있지 않고 엇갈려 오르내리며 균형을 이룬다.' },
  { id: 'crash', title: '여우 없이 토끼가 스스로 무너지게 하기', hint: '천적이 없으면 토끼는 어디까지 늘어날까요?',
    learned: '천적이 없으면 먹이가 버틸 수 있는 수(환경 수용력)를 넘어 늘어나고, 먹이가 바닥나 한꺼번에 굶어 죽는다.' },
  { id: 'foxless', title: '토끼는 남고 여우만 사라지게 하기', hint: '여우는 토끼를 찾지 못하면 굶어요.',
    learned: '먹이 사슬 위쪽의 동물은 수가 적고 먹이의 변화에 약해서 먼저 사라지기 쉽다.' },
  { id: 'chain', title: '비를 끊어 여우까지 사라지게 하기', hint: '여우는 풀을 먹지 않지만 풀이 없으면 살 수 없어요.',
    learned: '여우는 풀을 먹지 않아도 풀에 기대어 산다. 맨 아래의 식물이 줄면 그 영향이 먹이 사슬을 타고 위로 올라간다.' },
  { id: 'white', title: '갈색 토끼 무리를 흰 토끼 무리로 바꾸기', hint: '눈밭에서는 어떤 토끼가 여우의 눈에 덜 띌까요? 여우가 너무 많으면 바뀌기 전에 모두 잡혀요.',
    learned: '토끼 한 마리의 털색이 바뀐 것이 아니다. 눈에 덜 띄는 토끼가 더 많이 살아남아 새끼를 남기면서 무리 전체의 털색이 바뀐다(자연 선택).' },
];

export const ECO_SIM = { id: 'ecosystem', title: '생태계', subject: '생물', goal: '빈 땅에 토끼와 여우를 풀어 놓고 비와 기온을 바꿔 보세요. 늘고, 굶고, 쫓기고, 여러 세대에 걸쳐 모습까지 달라져요.' };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
export const cellAt = (x: number, y: number) => clamp(Math.floor(y), 0, LAND.h - 1) * LAND.w + clamp(Math.floor(x), 0, LAND.w - 1);
export const count = (s: EcoState, kind: Kind) => s.animals.reduce((n, a) => n + (a.kind === kind ? 1 : 0), 0);
export const grassShare = (s: EcoState) => s.grass.reduce((a, b) => a + b, 0) / s.grass.length;
export function meanCoat(s: EcoState): number {
  const rabbits = s.animals.filter(a => a.kind === 'rabbit');
  return rabbits.length ? rabbits.reduce((sum, a) => sum + a.coat, 0) / rabbits.length : 0;
}

/** Grass in a day, the least a cold day leaves of that, how much a coat hides, how far a young one's coat may differ. */
const NATURE = { grass: 0.58, cold: 0.615, plain: 0.13, drift: 0.36 };

/** How far off a fox notices a rabbit: a coat unlike the ground gives it away. */
export const noticedFrom = (coat: number, snow: number) => FOX.sight * (NATURE.plain + (1 - NATURE.plain) * Math.abs(coat - snow));

/** How much grass a climate grows in a day, for its best stretch; below 0 it withers. */
export function growth({ rain, temp }: Climate): number {
  if (rain < 10) return -0.12;
  return NATURE.grass * Math.min(1.3, rain / 50) * Math.max(NATURE.cold, Math.exp(-(((temp - 21) / 17) ** 2)));
}

const say = (s: EcoState, id: EcoEventId, text: string) => { s.log = [{ at: s.time, id, text }, ...s.log].slice(0, 30); };
const reach = (s: EcoState, id: EcoGoalId) => { if (!s.reached.includes(id)) s.reached = [...s.reached, id]; };

function dice(s: EcoState) {
  return () => { s.seed = (s.seed * 48271) % 2147483647; return s.seed / 2147483647; };
}

/** Lets animals out around a spot. */
export function release(before: EcoState, kind: Kind, x: number, y: number, n: number): EcoState {
  const s = { ...before, animals: [...before.animals] };
  const rand = dice(s);
  for (let i = 0; i < n && count(s, kind) < MOST[kind]; i++) {
    s.animals.push({ id: s.nextId++, kind, x: clamp(x + (rand() - 0.5) * 3, 0, LAND.w - 0.01), y: clamp(y + (rand() - 0.5) * 3, 0, LAND.h - 0.01), energy: 0.6, age: rand() * 10, coat: kind === 'rabbit' ? rand() * 0.4 : 0, heading: rand() * 7 });
  }
  return s;
}

/** Takes away every animal near a spot. */
export const removeAt = (s: EcoState, x: number, y: number, reach = 2): EcoState => ({ ...s, animals: s.animals.filter(a => Math.hypot(a.x - x, a.y - y) > reach) });

/** Only grass at first: who lives here is up to the learner. */
export function newEcoState(seed = 11): EcoState {
  const s: EcoState = { time: 0, seed, nextId: 1, grass: [], animals: [], snow: 0, history: [], log: [], peak: 0, together: 0, dry: 0, reached: [] };
  const rand = dice(s);
  s.grass = Array.from({ length: LAND.w * LAND.h }, () => 0.35 + 0.5 * rand());
  return s;
}

function tick(before: EcoState, climate: Climate, dt: number): EcoState {
  const s: EcoState = { ...before, time: before.time + dt, grass: [...before.grass] };
  const rand = dice(s);

  const wasSnow = s.snow > 0.5;
  s.snow = clamp(s.snow + (climate.temp <= 0 ? 0.15 : -0.2) * dt, 0, 1);
  if (!wasSnow && s.snow > 0.5) say(s, 'snow', '땅이 눈으로 덮였어요. 갈색 털은 멀리서도 눈에 띄어요.');
  if (wasSnow && s.snow <= 0.5) say(s, 'thaw', '눈이 녹았어요. 이제 흰 털이 눈에 띄어요.');

  const rate = growth(climate);
  for (let i = 0; i < s.grass.length; i++) {
    const g = s.grass[i];
    s.grass[i] = clamp(g + (rate > 0 ? rate * g * (1 - g) + 0.004 * rate : rate * g) * dt, 0.004, 1);
  }

  const rabbits = before.animals.filter(a => a.kind === 'rabbit').map(a => ({ ...a }));
  const foxes = before.animals.filter(a => a.kind === 'fox').map(a => ({ ...a }));
  const born: Animal[] = [];
  const eaten = new Set<number>();
  const go = (a: Animal, angle: number, speed: number) => {
    a.heading = angle;
    const x = a.x + Math.cos(angle) * speed * dt, y = a.y + Math.sin(angle) * speed * dt;
    // Turned back at the edge.
    if (x < 0 || x >= LAND.w || y < 0 || y >= LAND.h) a.heading = Math.atan2(LAND.h / 2 - a.y, LAND.w / 2 - a.x) + (rand() - 0.5);
    a.x = clamp(x, 0, LAND.w - 0.01); a.y = clamp(y, 0, LAND.h - 0.01);
  };
  const breed = (a: Animal, need: number, all: number) => {
    if (a.energy < need || all + born.length >= MOST[a.kind]) return;
    a.energy /= 2;
    born.push({ ...a, id: s.nextId++, age: 0, heading: rand() * 7, coat: a.kind === 'rabbit' ? clamp(a.coat + (rand() - 0.5) * NATURE.drift, 0, 1) : 0 });
  };

  for (const r of rabbits) {
    r.age += dt; r.energy -= RABBIT.burn * dt;
    let near: Animal | null = null, distance = RABBIT.sight;
    for (const f of foxes) { const d = Math.hypot(f.x - r.x, f.y - r.y); if (d < distance) { distance = d; near = f; } }
    if (near) go(r, Math.atan2(r.y - near.y, r.x - near.x) + (rand() - 0.5) * 0.8, RABBIT.flee);
    else {
      const here = cellAt(r.x, r.y);
      if (s.grass[here] > 0.12) {
        const bite = Math.min(s.grass[here] - 0.02, RABBIT.bite * dt);
        s.grass[here] -= bite; r.energy = Math.min(1.1, r.energy + bite * RABBIT.gain);
      }
      if (s.grass[here] < 0.3) {
        // Off to the greenest spot of a few it looks at.
        let best = r.heading, most = -1;
        for (let i = 0; i < 4; i++) { const angle = rand() * 6.283, g = s.grass[cellAt(r.x + Math.cos(angle) * 1.5, r.y + Math.sin(angle) * 1.5)]; if (g > most) { most = g; best = angle; } }
        go(r, best, RABBIT.walk);
      }
    }
    breed(r, RABBIT.breed, rabbits.length);
  }

  for (const f of foxes) {
    f.age += dt; f.energy -= FOX.burn * dt;
    let prey: Animal | null = null, distance = Infinity;
    if (f.energy < FOX.full) for (const r of rabbits) {
      if (eaten.has(r.id)) continue;
      const d = Math.hypot(f.x - r.x, f.y - r.y);
      if (d < distance && d < noticedFrom(r.coat, s.snow)) { distance = d; prey = r; }
    }
    if (prey) {
      go(f, Math.atan2(prey.y - f.y, prey.x - f.x), FOX.chase);
      if (Math.hypot(f.x - prey.x, f.y - prey.y) < 0.5) { eaten.add(prey.id); f.energy = Math.min(1.3, f.energy + FOX.gain); }
    } else go(f, f.heading + (rand() - 0.5) * 0.6, f.energy < FOX.full ? FOX.walk : 0.4);
    breed(f, FOX.breed, foxes.length);
  }

  const lives = (a: Animal) => a.energy > 0 && a.age < (a.kind === 'rabbit' ? RABBIT.life : FOX.life) && !eaten.has(a.id);
  s.animals = [...rabbits.filter(lives), ...foxes.filter(lives), ...born];
  return judge(s, before, climate, dt);
}

/** What is worth telling, and what has been brought about. */
function judge(s: EcoState, before: EcoState, climate: Climate, dt: number): EcoState {
  const rabbits = count(s, 'rabbit'), foxes = count(s, 'fox'), grass = grassShare(s);
  s.dry = climate.rain < 10 ? s.dry + dt : 0;
  s.peak = Math.max(s.peak, rabbits);
  if (s.peak > 120 && rabbits < s.peak * 0.5) {
    if (grass < 0.25 && foxes === 0) { say(s, 'crash', `토끼가 ${s.peak}마리까지 늘어 풀을 다 먹어 치웠고, 절반 넘게 굶어 죽었어요.`); if (s.dry === 0) reach(s, 'crash'); }
    s.peak = rabbits;
  }
  if (rabbits === 0 && count(before, 'rabbit') > 0) say(s, 'rabbits-gone', foxes > 0 ? '토끼가 모두 사라졌어요. 이제 여우도 먹을 것이 없어요.' : '토끼가 모두 사라졌어요.');
  if (foxes === 0 && count(before, 'fox') > 0) {
    say(s, 'foxes-gone', rabbits > 0 ? '여우가 모두 사라졌어요. 토끼를 막을 것이 없어요.' : '여우가 모두 사라졌어요.');
    if (rabbits > 0 && s.dry === 0) reach(s, 'foxless');
    if (s.dry > 5) reach(s, 'chain');
  }
  if (grass < 0.12 && !s.log.some(l => l.id === 'bare' && s.time - l.at < 40)) say(s, 'bare', '땅에 풀이 거의 남지 않았어요.');
  if (rabbits >= 20 && meanCoat(s) > 0.7 && s.snow > 0.5 && !s.reached.includes('white')) { say(s, 'white', '이제 무리의 대부분이 흰 토끼예요. 눈에 띄던 갈색 토끼는 새끼를 많이 남기지 못했어요.'); reach(s, 'white'); }
  s.together = rabbits > 0 && foxes > 0 ? s.together + dt : 0;
  if (s.together >= BALANCE_DAYS) reach(s, 'balance');

  const last = s.history[s.history.length - 1];
  if (!last || s.time - last.at >= 1) s.history = [...s.history.filter(p => s.time - p.at <= HISTORY_DAYS), { at: s.time, grass, rabbits, foxes }];
  return s;
}

/** What is going on right now, in one sentence. */
export function trend(s: EcoState): string {
  const rabbits = count(s, 'rabbit'), foxes = count(s, 'fox'), grass = grassShare(s);
  if (rabbits === 0 && foxes === 0) return grass < 0.1 ? '아무것도 살지 않는 땅이에요.' : '지금은 풀만 자라요.';
  if (rabbits === 0) return '여우가 먹이를 찾지 못해 굶고 있어요.';
  if (foxes === 0) return grass < 0.25 ? '풀이 모자라 굶는 토끼가 생겨요.' : '천적이 없어 토끼가 마음껏 늘고 있어요.';
  const past = [...s.history].reverse().find(p => s.time - p.at >= 8);
  if (!past || !past.foxes || !past.rabbits) return '여우가 가까이 오면 토끼가 달아나요.';
  const moreRabbits = rabbits > past.rabbits, moreFoxes = foxes > past.foxes;
  if (moreRabbits) return moreFoxes ? '토끼가 많아져 여우도 따라 늘고 있어요.' : '여우가 적어서 토끼가 다시 늘고 있어요.';
  // Which of the two it is, too little to eat or too many foxes, shows in the grass that is left.
  if (grass < 0.25) return '풀이 모자라 토끼가 줄고 있어요.';
  return moreFoxes ? '여우가 많아져 토끼가 줄고 있어요.' : '토끼가 줄어 여우도 굶고 있어요.';
}

/** The same land `days` later, always in tenths of a day. */
export function runEco(state: EcoState, climate: Climate, days: number): EcoState {
  let s = state;
  for (let i = Math.max(1, Math.round(days * 10)); i > 0; i--) s = tick(s, climate, 0.1);
  return s;
}
