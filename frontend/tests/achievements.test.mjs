import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasLocalData, localAchievements, localRecords } from '../src/utils/achievements.ts';

test('gathers the old local values of one profile', () => {
  const store = { 'pkps.crew.p': '20', 'pkps.voyages.p': '3', 'pkps.confidence.p': '{"sure":{"n":4,"correct":3}}', 'pkps.badges.p': '{"city-1":"2026-12-21"}', 'pkps.crew.other': '99', 'pkps.dockings.p': '2' };
  const a = localAchievements('p', k => store[k] ?? null);
  assert.equal(a.crewPoints, 20);
  assert.equal(a.voyages, 3);
  assert.equal(a.repairs, 2);
  assert.deepEqual(a.confidence.sure, { n: 4, correct: 3 });
  assert.deepEqual(a.confidence.guess, { n: 0, correct: 0 });
  assert.deepEqual(a.badges, { 'city-1': '2026-12-21' });
  assert.ok(hasLocalData(a));
  assert.equal(hasLocalData(localAchievements('q', () => null)), false);
  assert.equal(localAchievements('p', () => '{broken').badges && true, true);
});

test('gathers the old defence bests and this profile\'s race rounds', () => {
  const run = { at: 'x', total: 3, correct: 2, seconds: 30, answers: [[5, true]] };
  const store = { 'pkps-defense-best-pl1': '1200', 'pkps-defense-best-pl2': '0', 'pkps.race.p.moon.m.mixed': JSON.stringify(run),
    'pkps.race.other.moon.m.mixed': JSON.stringify(run), 'pkps.race.p.record.r.cloze': '{broken', 'pkps.crew.p': '3' };
  const out = localRecords('p', Object.keys(store), k => store[k] ?? null);
  assert.deepEqual(out.defense, { pl1: 1200 });
  assert.deepEqual(Object.keys(out.races), ['moon.m.mixed']);
});
