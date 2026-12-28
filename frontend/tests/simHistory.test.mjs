import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LAND, newHistoryState, people, realms, runHistory, touchLand } from '../src/utils/simHistory.ts';

const go = (s, seconds, rain = 100) => { for (let i = 0; i < seconds * 10; i++) s = runHistory(s, { rain }, 0.1); return s; };
const richest = (s, from, to) => {
  let best = [0, 0, -1];
  for (let y = 2; y < LAND.h - 2; y++) for (let x = from; x < to; x++) { let v = 0; for (let i = -2; i < 3; i++) for (let j = -2; j < 3; j++) v += s.ground[(y + j) * LAND.w + x + i] === 'river' ? 3 : s.ground[(y + j) * LAND.w + x + i] === 'plain' ? 1 : 0; if (v > best[2]) best = [x + 0.5, y + 0.5, v]; }
  return best;
};
const settled = (seed, ...ranges) => { let s = newHistoryState(seed); for (const [a, b] of ranges) { const [x, y] = richest(s, a, b); s = touchLand(s, 'settle', x, y); } return s; };
const seeds = [3, 8, 21];

test('by the river a village becomes a city and spreads', () => {
  for (const seed of seeds) { const s = go(settled(seed, [4, 14]), 70); assert.ok(s.reached.includes('city') && s.reached.includes('realm'), String(seed)); }
});

test('in the mountains a village stays small', () => {
  let s = newHistoryState(3);
  for (let x = 14; x < 26; x += 2) for (let y = 6; y < 18; y += 2) s = touchLand(s, 'hill', x, y);
  assert.ok((go(touchLand(s, 'settle', 19.5, 11.5), 60).towns.find(t => t.id === 1)?.people ?? 0) < 250);
});

test('two peoples who meet pass on what they know; without rain it all shrinks', () => {
  for (const seed of seeds) {
    const s = go(settled(seed, [4, 14], [20, 30]), 90);
    assert.ok(s.reached.includes('pass') && realms(s) >= 2, String(seed));
    assert.ok(!s.reached.includes('fall'));
    const dry = go(s, 50, 45);
    assert.ok(dry.reached.includes('fall') && people(dry) < 0.5 * people(s), String(seed));
  }
});

test('behind mountains a people falls behind', () => {
  let s = touchLand(newHistoryState(3), 'settle', 12.5, 5.5);
  for (let a = 0; a < 6.3; a += 0.2) s = touchLand(s, 'hill', 28 + 4.6 * Math.cos(a), 17 + 4.6 * Math.sin(a));
  assert.ok(go(touchLand(s, 'settle', 28.5, 17.5), 60).reached.includes('apart'));
});

test('nobody settles in the sea or on top of others', () => {
  const s = newHistoryState(3), sea = s.ground.lastIndexOf('sea');
  assert.equal(touchLand(s, 'settle', (sea % LAND.w) + 0.5, Math.floor(sea / LAND.w) + 0.5), s);
  const one = touchLand(s, 'settle', 12.5, 5.5);
  assert.equal(touchLand(one, 'settle', 12.9, 5.5), one);
});
