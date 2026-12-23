import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasLocalData, localAchievements } from '../src/utils/achievements.ts';

test('gathers the old local values of one profile', () => {
  const store = { 'pkps.crew.p': '20', 'pkps.voyages.p': '3', 'pkps.confidence.p': '{"sure":{"n":4,"correct":3}}', 'pkps.badges.p': '{"city-1":"2026-12-21"}', 'pkps.crew.other': '99', 'pkps.dockings.p': 'x' };
  const a = localAchievements('p', k => store[k] ?? null);
  assert.equal(a.crewPoints, 20);
  assert.equal(a.voyages, 3);
  assert.equal(a.dockings, 0);
  assert.deepEqual(a.confidence.sure, { n: 4, correct: 3 });
  assert.deepEqual(a.confidence.guess, { n: 0, correct: 0 });
  assert.deepEqual(a.badges, { 'city-1': '2026-12-21' });
  assert.ok(hasLocalData(a));
  assert.equal(hasLocalData(localAchievements('q', () => null)), false);
  assert.equal(localAchievements('p', () => '{broken').badges && true, true);
});
