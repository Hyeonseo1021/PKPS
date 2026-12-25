/** Asteroid defence: glossary terms fall as asteroids toward the planet; typing the right term
 *  shoots one down. Pure game rules (no drawing, no clock), so they can be tested. */
import { isClozeCorrect } from './cloze.ts';

export interface Card { termId: string; prompt: string; answer: string }
export interface Rock extends Card {
  id: number;
  x: number;        // 0..1 across the field
  y: number;        // 0 = top, GROUND = planet surface
  fallSeconds: number;
  spin: number;
  shape: number[];  // radius factors round the rock
}
export type GameEvent =
  | { kind: 'spawn'; rock: Rock }
  | { kind: 'hit'; rock: Rock; points: number }
  | { kind: 'miss'; input: string }
  | { kind: 'impact'; rock: Rock };

export interface Game {
  rocks: Rock[];
  queue: Card[];
  total: number;
  nextId: number;
  spawnIn: number;
  shield: number;
  score: number;
  combo: number;
  bestCombo: number;
  shots: number;
  hits: number;
  /** First result per term: true when shot down before it ever hit the planet. */
  results: Record<string, boolean>;
  requeued: Record<string, boolean>;
  over: null | 'won' | 'lost';
}

export const GROUND = 0.86;
export const SHIELD = 3;
const START_FALL = 15;   // seconds from top to ground at the start
const END_FALL = 7.5;    // ... when almost every card has been met
const START_GAP = 3.4;   // seconds between asteroids
const END_GAP = 1.7;
const MAX_DECK = 25;

type Rand = () => number;

/** Up to MAX_DECK cards: terms missed lately and due for review first, the rest after, each group shuffled. */
export function buildDeck(terms: { id: string; term: string; definition: string; missCount?: number | null; nextReviewDate?: string | null }[],
                          today: string, rand: Rand = Math.random): Card[] {
  const usable = terms.filter(t => t.term.trim() && t.definition.trim());
  const shuffle = <T,>(list: T[]) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  };
  const urgent = usable.filter(t => (t.missCount ?? 0) > 0 || !t.nextReviewDate || t.nextReviewDate.slice(0, 10) <= today);
  const rest = usable.filter(t => !urgent.includes(t));
  return [...shuffle(urgent), ...shuffle(rest)].slice(0, MAX_DECK)
    .map(t => ({ termId: t.id, prompt: t.definition.trim(), answer: t.term.trim() }));
}

export function newGame(deck: Card[]): Game {
  return { rocks: [], queue: [...deck], total: deck.length, nextId: 1, spawnIn: 0.8, shield: SHIELD, score: 0,
           combo: 0, bestCombo: 0, shots: 0, hits: 0, results: {}, requeued: {}, over: deck.length ? null : 'won' };
}

/** How far into the deck the player is (0..1): asteroids come faster and more often as it grows. */
const progress = (g: Game) => (g.total ? 1 - (g.queue.length + g.rocks.length) / g.total : 1);
const maxRocks = (g: Game) => (progress(g) < 0.3 ? 2 : progress(g) < 0.7 ? 3 : 4);

function spawn(g: Game, rand: Rand): Rock | null {
  const card = g.queue.shift();
  if (!card) return null;
  const p = progress(g);
  // Keep a new rock away from the others across the field, so labels don't sit on each other.
  let x = 0.15 + rand() * 0.7;
  for (let tries = 0; tries < 6 && g.rocks.some(r => Math.abs(r.x - x) < 0.18 && r.y < 0.35); tries++) x = 0.15 + rand() * 0.7;
  const rock: Rock = {
    ...card, id: g.nextId++, x, y: -0.06,
    fallSeconds: START_FALL - (START_FALL - END_FALL) * p,
    spin: (rand() - 0.5) * 1.6,
    shape: Array.from({ length: 9 }, () => 0.72 + rand() * 0.38),
  };
  g.rocks.push(rock);
  return rock;
}

/** Moves the game on by `dt` seconds. */
export function step(g: Game, dt: number, rand: Rand = Math.random): GameEvent[] {
  if (g.over) return [];
  const events: GameEvent[] = [];
  for (const rock of [...g.rocks]) {
    rock.y += (GROUND + 0.06) / rock.fallSeconds * dt;
    if (rock.y >= GROUND) {
      g.rocks = g.rocks.filter(r => r.id !== rock.id);
      g.shield -= 1;
      g.combo = 0;
      if (!(rock.termId in g.results)) g.results[rock.termId] = false;
      // Missed once: it comes round again near the end, so it can still be learned this round.
      if (!g.requeued[rock.termId]) { g.requeued[rock.termId] = true; g.queue.push({ termId: rock.termId, prompt: rock.prompt, answer: rock.answer }); }
      events.push({ kind: 'impact', rock });
    }
  }
  if (g.shield <= 0) { g.over = 'lost'; return events; }
  g.spawnIn -= dt;
  if (g.spawnIn <= 0 && g.rocks.length < maxRocks(g)) {
    const rock = spawn(g, rand);
    if (rock) events.push({ kind: 'spawn', rock });
    g.spawnIn = START_GAP - (START_GAP - END_GAP) * progress(g);
  }
  if (!g.queue.length && !g.rocks.length) g.over = 'won';
  return events;
}

/** The ways a term may be typed: the whole term, and for a term written in two forms
 *  ("과적합 (Overfitting)", "Overfitting/과적합", "과적합 overfitting") each form alone. */
export function answerForms(answer: string): string[] {
  const forms = new Set<string>([answer.trim()]);
  const add = (v: string) => { const t = v.trim(); if (t.replace(/[\s.,·'"`()\-_/]/g, '').length >= 2) forms.add(t); };
  const inside = [...answer.matchAll(/[(（[]([^)）\]]+)[)）\]]/g)].map(m => m[1]);
  const outside = answer.replace(/[(（[][^)）\]]*[)）\]]/g, ' ');
  for (const part of [...inside, outside]) {
    add(part);
    for (const piece of part.split(/[/|,;]|\s[-–=:]\s/)) {
      add(piece);
      // Hangul and Latin side by side with no mark between them.
      const hangul = piece.match(/[\u3131-\u318e\uac00-\ud7a3][\u3131-\u318e\uac00-\ud7a3\s\d·]*/g) ?? [];
      const latin = piece.match(/[A-Za-z][A-Za-z\s\d'\-.]*/g) ?? [];
      if (hangul.length && latin.length) [...hangul, ...latin].forEach(add);
    }
  }
  return [...forms];
}

/** Edit distance up to 2 (enough to tell "one typo" apart). */
function closeEnough(a: string, b: string): boolean {
  const norm = (v: string) => v.toLowerCase().replace(/[\s.,·'"`()\-_/]/g, '');
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (y.length < 5 || Math.abs(x.length - y.length) > 1) return false;
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length] <= 1;
}

/** Fires at the asteroid whose term was typed; the lowest one if several match. */
export function shoot(g: Game, input: string): GameEvent {
  if (g.over || !input.trim()) return { kind: 'miss', input };
  g.shots += 1;
  const exact = g.rocks.filter(r => answerForms(r.answer).some(f => isClozeCorrect(input, f)));
  const near = exact.length ? exact : g.rocks.filter(r => answerForms(r.answer).some(f => closeEnough(input, f)));
  const target = near.sort((a, b) => b.y - a.y)[0];
  if (!target) { g.combo = 0; return { kind: 'miss', input }; }
  g.rocks = g.rocks.filter(r => r.id !== target.id);
  g.hits += 1;
  g.combo += 1;
  g.bestCombo = Math.max(g.bestCombo, g.combo);
  if (!(target.termId in g.results)) g.results[target.termId] = true;
  // Shot down high up is worth more; a streak adds on.
  const points = 100 + Math.round(100 * Math.max(0, 1 - target.y / GROUND)) + 20 * (g.combo - 1);
  g.score += points;
  if (!g.queue.length && !g.rocks.length) g.over = 'won';
  return { kind: 'hit', rock: target, points };
}
