import assert from 'node:assert/strict';
import test from 'node:test';
import { buildHeatmap, heatLevel } from '../src/utils/studyHeatmap.ts';

test('heat levels grow with the number of items', () => {
  assert.deepEqual([0, 1, 5, 10, 25].map(heatLevel), [0, 1, 2, 3, 4]);
});

test('heatmap has Monday-first weeks ending in the current week', () => {
  // 2026-12-08 is a Tuesday.
  const columns = buildHeatmap([{ date: '2026-12-08', items: 7 }, { date: '2026-12-01', items: 1 }], '2026-12-08', 2);
  assert.equal(columns.length, 2);
  assert.equal(columns[0][0].date, '2026-11-30');
  assert.equal(columns[1][0].date, '2026-12-07');
  assert.deepEqual(columns[1][1], { date: '2026-12-08', items: 7, level: 2, future: false });
  assert.equal(columns[0][1].items, 1);
  assert.equal(columns[1][2].future, true);
});
