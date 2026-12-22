import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeStates, newlyEarned, BADGES } from '../src/utils/badges.ts';

const zero = { notes: 0, terms: 0, cities: 0, streak: 0, studyMinutes: 0, concepts: 0, crossLinks: 0, capsulesBuried: 0, capsulesGrown: 0,
  robotPoints: 0, voyages: 0, defenseBest: 0, dockings: 0, alignments: 0, calibratedRated: 0, calibratedBias: null };

test('ids are unique', () => {
  assert.equal(new Set(BADGES.map(b => b.id)).size, BADGES.length);
});

test('nothing earned at the start, progress grows', () => {
  assert.equal(badgeStates(zero).filter(s => s.earned).length, 0);
  const s = badgeStates({ ...zero, notes: 12, streak: 3 });
  const by = Object.fromEntries(s.map(x => [x.badge.id, x]));
  assert.ok(by['first-landing'].earned && by['archivist-10'].earned && by['streak-3'].earned);
  assert.equal(by['archivist-50'].earned, false);
  assert.equal(by['archivist-50'].progress, 12 / 50);
});

test('calibration medal needs both enough answers and a good feel', () => {
  const by = ctx => Object.fromEntries(badgeStates({ ...zero, ...ctx }).map(x => [x.badge.id, x]));
  assert.equal(by({ calibratedRated: 40, calibratedBias: -0.3 }).calibrated.earned, false);
  assert.equal(by({ calibratedRated: 40, calibratedBias: 0.05 }).calibrated.earned, true);
  assert.equal(by({ calibratedRated: 10, calibratedBias: 0 }).calibrated.earned, false);
});

test('announces each medal once', () => {
  const states = badgeStates({ ...zero, notes: 1 });
  const first = newlyEarned(states, {}, 'T1');
  assert.deepEqual(first.fresh.map(b => b.id), ['first-landing']);
  assert.equal(first.next['first-landing'], 'T1');
  const again = newlyEarned(states, first.next, 'T2');
  assert.deepEqual(again.fresh, []);
  assert.equal(again.next['first-landing'], 'T1');
});
