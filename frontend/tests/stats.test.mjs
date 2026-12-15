import assert from 'node:assert/strict';
import test from 'node:test';
import { compare, datePosition, dailySeries, summarize, understandingChange } from '../src/utils/stats.ts';

const days = [
  { date: '2026-12-15', items: 10, correct: 8, sessions: 1, seconds: 600 },
  { date: '2026-12-13', items: 10, correct: 6, sessions: 1, seconds: 300 },
  { date: '2026-12-01', items: 4, correct: 1, sessions: 1, seconds: 60 },
];

test('daily series fills empty days and ends today', () => {
  const series = dailySeries(days, '2026-12-15', 3);
  assert.deepEqual(series.map(p => [p.date, p.items, p.accuracy]), [['2026-12-13', 10, 60], ['2026-12-14', 0, null], ['2026-12-15', 10, 80]]);
});

test('summary and comparison with the period before', () => {
  assert.deepEqual(summarize(dailySeries(days, '2026-12-15', 7)), { activeDays: 2, items: 20, accuracy: 70, minutes: 15 });
  const result = compare(days, '2026-12-15', 7);
  assert.equal(result.before.items, 0);
  assert.equal(result.accuracyChange, null);
  assert.equal(compare(days, '2026-12-15', 14).now.items, 20); // 14 days start on 12-02
  assert.equal(compare(days, '2026-12-15', 15).now.items, 24);
  const month = compare(days, '2026-12-15', 10);
  assert.equal(month.before.accuracy, 25);
  assert.equal(month.accuracyChange, 70 - 25);
});

test('understanding change and chart positions', () => {
  assert.equal(understandingChange([{ date: 'a', understanding: 40 }, { date: 'b', understanding: 55 }]), 15);
  assert.equal(understandingChange([{ date: 'a', understanding: 40 }]), null);
  assert.equal(datePosition('2026-12-15', '2026-12-15', 30), 1);
  assert.equal(datePosition('2026-11-16', '2026-12-15', 30), 0);
});
