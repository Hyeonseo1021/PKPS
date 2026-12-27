// Inside the running PC: which thread each core works on, and which pages are in memory.
// It is the same machine as simRig.ts, slowed down enough to watch. A core changes thread twice a second
// instead of hundreds of times, and a page is a whole GB instead of 4 KB.
// How long programs wait here is what slows the game and the rest down over there.

export type AppId = 'game' | 'render' | 'browser';
export type OwnerId = 'os' | AppId;
export type PagePolicy = 'lru' | 'fifo';

/** gb: pages it uses. touches: how many pages it looks at each second. awake: how often a thread of it has work. */
const OWNERS: Record<OwnerId, { gb: number; touches: number; awake: number }> = {
  os: { gb: 3, touches: 10, awake: 0.25 },
  game: { gb: 10, touches: 30, awake: 1 },
  render: { gb: 6, touches: 30, awake: 1 },
  browser: { gb: 5, touches: 10, awake: 0.3 },
};
const threadsOf = (owner: OwnerId, cores: number) => (owner === 'game' ? 5 : owner === 'render' ? cores : owner === 'browser' ? 2 : 1);

export const SLICE = 0.5;
/** Most touches go to the pages a program uses all the time; the others are gone through one after another. */
const HOT_PAGES = 0.6, HOT_TOUCHES = 0.9;

export interface Frame { owner: OwnerId; page: number; loadedAt: number; usedAt: number }
export interface Thread { owner: OwnerId; n: number; core: number | null; awake: boolean; ranAt: number }
export interface PageLoad { owner: OwnerId; page: number; left: number }

export interface OsState {
  time: number;
  seed: number;
  frames: (Frame | null)[];
  threads: Thread[];
  /** Waiting for the disk, first come first served. A program waits for one page at a time. */
  loads: PageLoad[];
  sliceLeft: number;
  /** Where each program is in the pages it goes through in order. */
  next: Record<OwnerId, number>;
  /** Share of the time a program was not waiting for a page, over the last seconds. */
  flow: Record<AppId, number>;
  /** Cores a program got, over the last seconds. */
  cores: Record<OwnerId, number>;
  faults: number;
  /** Faults that had to push another page out. */
  evictions: number;
  faultRate: number;
  lastOut: { owner: OwnerId; page: number; at: number } | null;
}
export interface OsSetup { cores: number; gb: number; loadSeconds: number; apps: AppId[]; policy: PagePolicy; gameFirst: boolean }

export const memoryNeeded = (apps: AppId[]) => apps.reduce((sum, app) => sum + OWNERS[app].gb, OWNERS.os.gb);
export const pagesOf = (owner: OwnerId) => OWNERS[owner].gb;

export function newOsState(gb: number): OsState {
  const frames: (Frame | null)[] = Array.from({ length: gb }, (_, i) => (i < OWNERS.os.gb ? { owner: 'os', page: i, loadedAt: 0, usedAt: 0 } : null));
  return {
    time: 0, seed: 7, frames, threads: [], loads: [], sliceLeft: 0, next: { os: 0, game: 0, render: 0, browser: 0 }, flow: { game: 1, render: 1, browser: 1 },
    cores: { os: 0, game: 0, render: 0, browser: 0 }, faults: 0, evictions: 0, faultRate: 0, lastOut: null,
  };
}

/** The page to give up: the one unused for longest, or simply the one that came in first. The system's own stay. */
export function victim(frames: (Frame | null)[], policy: PagePolicy): number {
  let out = -1;
  frames.forEach((f, i) => {
    if (!f || f.owner === 'os') return;
    const best = out < 0 ? null : frames[out]!;
    if (!best || (policy === 'lru' ? f.usedAt < best.usedAt : f.loadedAt < best.loadedAt)) out = i;
  });
  return out;
}

export function osTick(before: OsState, setup: OsSetup, dt: number): OsState {
  const s: OsState = {
    ...before, time: before.time + dt, frames: [...before.frames], loads: [...before.loads], next: { ...before.next }, flow: { ...before.flow }, cores: { ...before.cores },
  };
  const rand = () => { s.seed = (s.seed * 48271) % 2147483647; return s.seed / 2147483647; };
  const running: OwnerId[] = ['os', ...setup.apps];
  const open = (owner: OwnerId) => running.includes(owner);

  // A program that was closed gives everything back.
  s.frames = s.frames.map(f => (f && !open(f.owner) ? null : f));
  s.loads = s.loads.filter(l => open(l.owner));
  for (const app of ['game', 'render', 'browser'] as const) if (!open(app)) { s.flow[app] = 1; s.next[app] = 0; }

  // The disk brings in one page at a time.
  const load = s.loads[0];
  if (load) {
    const left = load.left - dt;
    if (left > 1e-9) s.loads[0] = { ...load, left };
    else {
      s.loads.shift();
      let at = s.frames.indexOf(null);
      if (at < 0) {
        at = victim(s.frames, setup.policy);
        const out = s.frames[at]!;
        s.evictions++;
        s.lastOut = { owner: out.owner, page: out.page, at: s.time };
      }
      s.frames[at] = { owner: load.owner, page: load.page, loadedAt: s.time, usedAt: s.time };
    }
  }
  const waiting = (owner: OwnerId) => s.loads.some(l => l.owner === owner);

  // Each core takes a thread for one slice. Whoever ran longest ago goes first, unless the game may jump the queue.
  s.sliceLeft -= dt;
  const wanted = running.reduce((sum, owner) => sum + threadsOf(owner, setup.cores), 0);
  if (s.sliceLeft <= 1e-9 || s.threads.length !== wanted) {
    s.sliceLeft = SLICE;
    const threads = running.flatMap(owner => Array.from({ length: threadsOf(owner, setup.cores) }, (_, n) => {
      const old = before.threads.find(t => t.owner === owner && t.n === n);
      return { owner, n, core: null as number | null, awake: rand() < OWNERS[owner].awake, ranAt: old?.ranAt ?? s.time - rand() };
    }));
    const queue = threads.filter(t => t.awake && !waiting(t.owner))
      .sort((a, b) => (setup.gameFirst ? Number(b.owner === 'game') - Number(a.owner === 'game') : 0) || a.ranAt - b.ranAt);
    queue.slice(0, setup.cores).forEach((t, core) => { t.core = core; t.ranAt = s.time + core * 1e-6; });
    s.threads = threads;
  }

  // Programs with a core look at their pages. One that is not in memory is a page fault: the program waits for the disk.
  let faults = 0;
  for (const owner of running) {
    const { gb, touches } = OWNERS[owner];
    if (waiting(owner) || !s.threads.some(t => t.owner === owner && t.core !== null)) continue;
    const hot = Math.ceil(gb * HOT_PAGES);
    for (let n = touches * dt; n > 0; n--) {
      if (n < 1 && rand() > n) break;
      const page = rand() < HOT_TOUCHES ? Math.floor(rand() * hot) : hot + (s.next[owner]++ % (gb - hot));
      const at = s.frames.findIndex(f => f?.owner === owner && f.page === page);
      if (at < 0) { faults++; s.loads.push({ owner, page, left: setup.loadSeconds }); break; }
      s.frames[at] = { ...s.frames[at]!, usedAt: s.time };
    }
  }
  s.faults += faults;

  const blend = (old: number, now: number, seconds: number) => old + (now - old) * Math.min(1, dt / seconds);
  s.faultRate = blend(s.faultRate, faults / dt, 3);
  for (const app of setup.apps) s.flow[app] = blend(s.flow[app], waiting(app) ? 0 : 1, 3);
  for (const owner of ['os', 'game', 'render', 'browser'] as const) s.cores[owner] = blend(s.cores[owner], s.threads.filter(t => t.owner === owner && t.core !== null && !waiting(owner)).length, 2);
  return s;
}
