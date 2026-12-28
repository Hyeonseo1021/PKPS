import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bound, newSpaceState, removeOrb, runSpace, throwOrb } from '../src/utils/simSpace.ts';

const go = (s, seconds) => { for (let i = 0; i < seconds * 30; i++) s = runSpace(s, 1 / 30); return s; };
const thrown = (kind, v, seconds, x = 28) => go(throwOrb(newSpaceState(), kind, x, 12, 0, v), seconds);

test('how fast it is thrown sideways decides between falling, circling and leaving', () => {
  assert.ok(thrown('planet', 0, 5).reached.includes('fall'));
  assert.ok(thrown('planet', 7.07, 25).reached.includes('orbit'));
  assert.ok(!thrown('planet', 7.07, 25).reached.includes('oval'));
  assert.ok(thrown('planet', 4.5, 15).reached.includes('oval'));
  const gone = thrown('planet', 10.5, 15);
  assert.ok(gone.reached.includes('escape') && gone.orbs.length === 1);
});

test('an orbit neither gains nor loses', () => {
  const energy = s => bound(s.orbs[1], s.orbs[0]);
  const start = throwOrb(newSpaceState(), 'planet', 28, 12, 0, 5);
  assert.ok(Math.abs(energy(go(start, 20)) / energy(start) - 1) < 0.02);
});

test('two stars circle their common centre, which stays in view', () => {
  const s = thrown('star', 9, 25);
  assert.ok(s.reached.includes('binary'));
  const middle = s.orbs.reduce((sum, o) => sum + o.x * o.mass, 0) / 800;
  assert.ok(Math.abs(middle - 20) < 0.5);
});

test('merging keeps the mass, and things can be cleared away', () => {
  const s = thrown('giant', 0, 5);
  assert.deepEqual(s.orbs.map(o => o.mass), [420]);
  assert.equal(removeOrb(s, s.orbs[0].x, s.orbs[0].y).orbs.length, 0);
  assert.equal(runSpace(removeOrb(s, s.orbs[0].x, s.orbs[0].y), 1).orbs.length, 0);
});
