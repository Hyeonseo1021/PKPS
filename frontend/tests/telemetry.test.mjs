import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTelemetry } from '../src/utils/telemetry.ts';

test('telemetry totals reflect records, review dates, and planet ownership', () => {
  const now = new Date(2026, 11, 2, 12).getTime();
  const planets = [
    { id: 'p1', name: 'First', moons: [{ id: 'm1' }, { id: 'm2' }] },
    { id: 'p2', name: 'Second', moons: [{ id: 'm3' }] },
  ];
  const records = [
    { id: 'r1', moonId: 'm1', understandingLevel: 80, reviewStage: 4, nextReviewDate: '2026-12-02', createdAt: '2026-11-01T00:00:00Z' },
    { id: 'r2', moonId: 'm1', understandingLevel: 40, reviewStage: 1, nextReviewDate: '2026-12-03', createdAt: '2026-11-01T00:00:00Z' },
    { id: 'r3', moonId: 'm3', understandingLevel: 60, reviewStage: 0, createdAt: new Date(now - 20 * 60_000).toISOString() },
  ];

  const summary = buildTelemetry(planets, records, now);
  assert.deepEqual({
    planets: summary.planetCount,
    moons: summary.moonCount,
    activeMoons: summary.activeMoonCount,
    records: summary.recordCount,
    due: summary.dueCount,
    average: summary.averageUnderstanding,
    mastery: summary.masteryCount,
  }, { planets: 2, moons: 3, activeMoons: 2, records: 3, due: 2, average: 60, mastery: 1 });
  assert.deepEqual(summary.planets.map(planet => [planet.name, planet.recordCount, planet.dueCount, planet.averageUnderstanding]), [
    ['First', 2, 1, 60],
    ['Second', 1, 1, 60],
  ]);
});

test('empty telemetry does not imply an understanding score', () => {
  const summary = buildTelemetry([], [], Date.now());
  assert.equal(summary.averageUnderstanding, null);
  assert.equal(summary.recordCount, 0);
});
