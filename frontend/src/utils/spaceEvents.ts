// Space events: surprise moments on the main screen that turn into short practice.
//
//   comet     돌발 퀴즈: passes by for 90 s; a few quick cards from random notes.
//   blackhole 잊혀가는 기록: notes long overdue for review get pulled back out.
//   eclipse   일식: the planet with the most due notes asks for a focused session today.
//   meteor    유성우: items missed in earlier practice come back together.
//   (solar flare, a bonus for answers right in a row, lives inside the practice screen.)
//
// Rules here are pure so they can be tested; memory is kept per profile in localStorage.
import type { KnowledgeRecord, Planet, Term } from '../store/appStore.ts';
import { getReviewDueType } from './reviewSchedule.ts';

export type SpaceEventKind = 'comet' | 'blackhole' | 'eclipse' | 'meteor';

export interface SpaceEvent {
  id: string;
  kind: SpaceEventKind;
  startedAt: number;
  /** When it disappears if not taken; null stays until dismissed. */
  expiresAt: number | null;
  recordIds: string[];
  termIds: string[];
  planetId?: string;
  title: string;
  description: string;
}

export interface Miss { kind: 'record' | 'term'; id: string; at: number }

export interface EventMemory {
  date: string;
  shownToday: Partial<Record<SpaceEventKind, number>>;
  lastShown: Partial<Record<SpaceEventKind, number>>;
  lastAny: number;
  misses: Miss[];
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const RULES = {
  maxPerDay: 4,
  minGap: 5 * MINUTE,
  cometDuration: 90_000,
  cometPerDay: 3,
  cometGap: 20 * MINUTE,
  cometChance: 0.35,
  blackholeOverdueDays: 7,
  blackholeNeverReviewedDays: 21,
  blackholeDuration: 10 * MINUTE,
  eclipseMinDue: 3,
  meteorMinMisses: 4,
  meteorGap: 3 * 60 * MINUTE,
  meteorDuration: 10 * MINUTE,
  missesKept: 40,
};

const MEMO = 'Memo';
const localDay = (now: number) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const notesOf = (records: KnowledgeRecord[]) => records.filter(r => r.sourceType !== MEMO);

export const emptyMemory = (now: number): EventMemory => ({ date: localDay(now), shownToday: {}, lastShown: {}, lastAny: 0, misses: [] });

/** The same memory with today's counters reset when the day has changed. */
export const forToday = (memory: EventMemory, now: number): EventMemory =>
  memory.date === localDay(now) ? memory : { ...memory, date: localDay(now), shownToday: {} };

/** Notes whose review is at least a week overdue, or that were never reviewed for three weeks. Oldest first. */
export function forgottenRecords(records: KnowledgeRecord[], now: number, limit = 2): KnowledgeRecord[] {
  const overdueBefore = localDay(now - RULES.blackholeOverdueDays * DAY);
  const age = (r: KnowledgeRecord) => (r.nextReviewDate ? r.nextReviewDate.slice(0, 10) : r.createdAt.slice(0, 10));
  return notesOf(records)
    .filter(r => (r.nextReviewDate
      ? r.nextReviewDate.slice(0, 10) <= overdueBefore
      : now - new Date(r.createdAt).getTime() >= RULES.blackholeNeverReviewedDays * DAY))
    .sort((a, b) => age(a).localeCompare(age(b)))
    .slice(0, limit);
}

/** The planet with the most due notes, if it has enough to be worth a focused session. */
export function eclipseTarget(planets: Planet[], records: KnowledgeRecord[], now: number): { planet: Planet; due: number } | null {
  let best: { planet: Planet; due: number } | null = null;
  for (const planet of planets) {
    const moonIds = new Set(planet.moons.map(m => m.id));
    const due = notesOf(records).filter(r => moonIds.has(r.moonId) && getReviewDueType(r, now) !== null).length;
    if (due >= RULES.eclipseMinDue && (!best || due > best.due)) best = { planet, due };
  }
  return best;
}

/** Up to three notes, weaker ones more likely, and up to two glossary terms. */
export function cometPick(records: KnowledgeRecord[], terms: Term[], rand: () => number) {
  const pool = notesOf(records).map(r => ({ id: r.id, weight: 1 + (100 - r.understandingLevel) / 25 }));
  const recordIds: string[] = [];
  while (recordIds.length < 3 && pool.length > 0) {
    const total = pool.reduce((sum, p) => sum + p.weight, 0);
    let roll = rand() * total;
    const index = Math.max(0, pool.findIndex(p => (roll -= p.weight) < 0));
    recordIds.push(pool.splice(index, 1)[0].id);
  }
  const termPool = [...terms];
  const termIds: string[] = [];
  while (termIds.length < 2 && termPool.length > 0) termIds.push(termPool.splice(Math.floor(rand() * termPool.length), 1)[0].id);
  return { recordIds, termIds };
}

/** Missed items as stored on notes and cards (missCount, missedAt), one entry per miss. */
export function missesFromItems(records: KnowledgeRecord[], terms: Term[]): Miss[] {
  const misses: Miss[] = [];
  const add = (kind: Miss['kind'], item: { id: string; missCount?: number | null; missedAt?: string | null }) => {
    const at = item.missedAt ? Date.parse(item.missedAt) : 0;
    for (let i = 0; i < (item.missCount ?? 0); i++) misses.push({ kind, id: item.id, at: Number.isFinite(at) ? at : 0 });
  };
  for (const record of records) if (record.sourceType !== MEMO) add('record', record);
  for (const term of terms) add('term', term);
  return misses;
}

/** Distinct missed items, most recent first. */
export function pendingMisses(memory: EventMemory): Miss[] {
  const seen = new Set<string>();
  return [...memory.misses].sort((a, b) => b.at - a.at).filter(m => {
    const key = `${m.kind}:${m.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Wrong items remembered, right ones forgotten, in memory. The app keeps misses on the notes and
 *  cards instead (backend practice_service.miss_updates); this stays for building memories in tests. */
export function updateMisses(memory: EventMemory, results: { kind: 'record' | 'term'; id: string; correct: boolean }[], now: number): EventMemory {
  const fixed = new Set(results.filter(r => r.correct).map(r => `${r.kind}:${r.id}`));
  const added = results.filter(r => !r.correct).map(r => ({ kind: r.kind, id: r.id, at: now }));
  const kept = memory.misses.filter(m => !fixed.has(`${m.kind}:${m.id}`));
  return { ...memory, misses: [...added, ...kept].slice(0, RULES.missesKept) };
}

export function markShown(memory: EventMemory, kind: SpaceEventKind, now: number): EventMemory {
  const today = forToday(memory, now);
  return {
    ...today,
    shownToday: { ...today.shownToday, [kind]: (today.shownToday[kind] ?? 0) + 1 },
    lastShown: { ...today.lastShown, [kind]: now },
    lastAny: now,
  };
}

export interface EventContext {
  records: KnowledgeRecord[];
  terms: Term[];
  planets: Planet[];
  memory: EventMemory;
  now: number;
  rand: () => number;
}

/** The event that should start now, or null. Called every half minute while the main screen is open. */
export function nextEvent({ records, terms, planets, memory: stored, now, rand }: EventContext): SpaceEvent | null {
  const memory = forToday(stored, now);
  const shownToday = Object.values(memory.shownToday).reduce((sum, n) => sum + (n ?? 0), 0);
  if (shownToday >= RULES.maxPerDay || now - memory.lastAny < RULES.minGap) return null;
  const base = { startedAt: now, termIds: [] as string[] };
  const id = (kind: SpaceEventKind) => `${kind}-${now}`;

  const eclipse = !memory.shownToday.eclipse && eclipseTarget(planets, records, now);
  if (eclipse) {
    return {
      ...base, id: id('eclipse'), kind: 'eclipse', expiresAt: null, recordIds: [], planetId: eclipse.planet.id,
      title: `${eclipse.planet.name}에 일식`,
      description: `복습할 때가 된 기록 ${eclipse.due}개가 그림자에 들어갔어요. 오늘은 이 행성에 집중해 보세요.`,
    };
  }

  const misses = pendingMisses(memory);
  const lastMeteor = memory.lastShown.meteor ?? 0;
  if (misses.length >= RULES.meteorMinMisses && now - lastMeteor >= RULES.meteorGap) {
    const picked = misses.slice(0, 8);
    return {
      ...base, id: id('meteor'), kind: 'meteor', expiresAt: now + RULES.meteorDuration,
      recordIds: picked.filter(m => m.kind === 'record').map(m => m.id),
      termIds: picked.filter(m => m.kind === 'term').map(m => m.id),
      title: '유성우',
      description: `지난번에 틀렸던 ${picked.length}개가 한꺼번에 쏟아져요.`,
    };
  }

  const forgotten = !memory.shownToday.blackhole ? forgottenRecords(records, now) : [];
  if (forgotten.length > 0) {
    return {
      ...base, id: id('blackhole'), kind: 'blackhole', expiresAt: now + RULES.blackholeDuration,
      recordIds: forgotten.map(r => r.id),
      title: '블랙홀',
      description: `오래 안 본 기록 ${forgotten.length}개가 빨려 들어가고 있어요: ${forgotten.map(r => r.title).join(', ')}`,
    };
  }

  const lastComet = memory.lastShown.comet ?? 0;
  if ((memory.shownToday.comet ?? 0) < RULES.cometPerDay && now - lastComet >= RULES.cometGap
      && notesOf(records).length >= 2 && rand() < RULES.cometChance) {
    const picked = cometPick(records, terms, rand);
    return {
      ...base, ...picked, id: id('comet'), kind: 'comet', expiresAt: now + RULES.cometDuration,
      title: '혜성 접근',
      description: '혜성이 지나가는 동안 잡으면 돌발 퀴즈가 열려요.',
    };
  }
  return null;
}

/** An event of the given kind built from whatever material exists, for previewing from settings. */
export function previewEvent(kind: SpaceEventKind, { records, terms, planets, memory, now, rand }: EventContext): SpaceEvent {
  const notes = notesOf(records);
  const base = { id: `${kind}-preview-${now}`, kind, startedAt: now, recordIds: [] as string[], termIds: [] as string[] };
  switch (kind) {
    case 'comet':
      return { ...base, ...cometPick(records, terms, rand), expiresAt: now + RULES.cometDuration,
        title: '혜성 접근', description: '혜성이 지나가는 동안 잡으면 돌발 퀴즈가 열려요.' };
    case 'blackhole': {
      const picked = forgottenRecords(records, now);
      const list = picked.length > 0 ? picked : notes.slice(0, 2);
      return { ...base, recordIds: list.map(r => r.id), expiresAt: now + RULES.blackholeDuration, title: '블랙홀',
        description: `오래 안 본 기록 ${list.length}개가 빨려 들어가고 있어요${list.length ? `: ${list.map(r => r.title).join(', ')}` : '.'}` };
    }
    case 'meteor': {
      const misses = pendingMisses(memory).slice(0, 8);
      const recordIds = misses.length > 0 ? misses.filter(m => m.kind === 'record').map(m => m.id) : notes.slice(0, 4).map(r => r.id);
      const termIds = misses.filter(m => m.kind === 'term').map(m => m.id);
      return { ...base, recordIds, termIds, expiresAt: now + RULES.meteorDuration, title: '유성우',
        description: `지난번에 틀렸던 ${recordIds.length + termIds.length}개가 한꺼번에 쏟아져요.` };
    }
    case 'eclipse': {
      const target = eclipseTarget(planets, records, now) ?? (planets[0] ? { planet: planets[0], due: 0 } : null);
      return { ...base, expiresAt: null, planetId: target?.planet.id, title: `${target?.planet.name ?? '행성'}에 일식`,
        description: `복습할 때가 된 기록 ${target?.due ?? 0}개가 그림자에 들어갔어요. 오늘은 이 행성에 집중해 보세요.` };
    }
  }
}

// ---------- persistence ----------
const OFF_KEY = 'pkps-space-events-off';

export function eventsEnabled(): boolean {
  try {
    return window.localStorage.getItem(OFF_KEY) !== '1';
  } catch {
    return true;
  }
}

export function setEventsEnabled(enabled: boolean) {
  try {
    if (enabled) window.localStorage.removeItem(OFF_KEY);
    else window.localStorage.setItem(OFF_KEY, '1');
  } catch {
    // Without storage the setting only lasts until the app closes.
  }
}
const storageKey = (profileId: string) => `pkps-space-events:${profileId}`;

export function loadMemory(profileId: string, now: number): EventMemory {
  try {
    const raw = window.localStorage.getItem(storageKey(profileId));
    if (raw) return forToday({ ...emptyMemory(now), ...JSON.parse(raw) }, now);
  } catch {
    // Storage can be unavailable or hold something unreadable; start fresh.
  }
  return emptyMemory(now);
}

export function saveMemory(profileId: string, memory: EventMemory) {
  try {
    window.localStorage.setItem(storageKey(profileId), JSON.stringify(memory));
  } catch {
    // Not being able to remember only means an event may come again.
  }
}
