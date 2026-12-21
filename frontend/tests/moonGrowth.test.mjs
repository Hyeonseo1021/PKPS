import assert from 'node:assert/strict';
import test from 'node:test';
import { moonGrowth } from '../src/utils/moonGrowth.ts';

const now = Date.parse('2026-12-21T12:00:00');
const note = (understandingLevel, extra = {}) => ({ understandingLevel, nextReviewDate: '2026-12-25', updatedAt: '2026-12-20T10:00:00', ...extra });

test('no notes, or only memos: untouched', () => {
  assert.equal(moonGrowth([], now).stage, 0);
  assert.equal(moonGrowth([note(90, { sourceType: 'Memo' })], now).label, '미개척');
});

test('notes and understanding raise it from landing to base to city', () => {
  assert.equal(moonGrowth([note(30)], now).stage, 1);
  assert.equal(moonGrowth([note(60), note(55)], now).stage, 2);
  const city = moonGrowth([note(80), note(75), note(85)], now);
  assert.equal(city.stage, 3);
  assert.equal(city.label, '도시');
  assert.equal(city.lights, 48);
  assert.equal(moonGrowth([note(100), note(100)], now).stage, 2, 'a city needs at least three notes');
});

test('long-overdue notes and weeks without touching it cool a moon down', () => {
  const cold = moonGrowth([note(80, { nextReviewDate: '2026-12-01' }), note(80, { nextReviewDate: '2026-12-05' }), note(80)], now);
  assert.ok(cold.neglect > 0.6);
  assert.equal(cold.label, '도시 · 식어 가는 중');
  assert.ok(cold.lights < 48);
  const idle = moonGrowth([note(50, { updatedAt: '2026-11-01T00:00:00' })], now);
  assert.equal(idle.neglect, 0.6);
  assert.equal(moonGrowth([note(50, { nextReviewDate: '2026-12-18' })], now).neglect, 0, 'a few days late is not neglect');
});
