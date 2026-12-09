import assert from 'node:assert/strict';
import test from 'node:test';
import { buildForecast } from '../src/utils/reviewForecast.ts';

const now = new Date(2026, 11, 9, 10, 0).getTime(); // Wed 9 Dec 2026, local time
const record = (id, nextReviewDate, sourceType = 'Blank') => ({ id, nextReviewDate, sourceType, createdAt: '2026-11-01T00:00:00Z', reviewStage: 1 });

test('overdue and due notes land on today, later ones on their day', () => {
  const days = buildForecast([
    record('a', '2026-12-01'), record('b', '2026-12-09'), record('c', '2026-12-11'), record('d', '2026-12-30'),
    record('m', '2026-12-01', 'Memo'),
  ], [], now);
  assert.equal(days.length, 7);
  assert.deepEqual(days.map(d => d.records), [2, 0, 1, 0, 0, 0, 0]);
  assert.equal(days[0].weekday, '오늘');
  assert.equal(days[2].weekday, '금');
});

test('new glossary cards are due today', () => {
  const days = buildForecast([], [{ id: 't1', nextReviewDate: null }, { id: 't2', nextReviewDate: '2026-12-10' }], now);
  assert.deepEqual(days.slice(0, 2).map(d => d.terms), [1, 1]);
});
