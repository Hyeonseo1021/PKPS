import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agoText, arrivalText, groupCapsules } from '../src/utils/capsules.ts';

const NOW = new Date(2026, 11, 22, 15, 0).getTime();
const at = (y, m, d, h = 10) => new Date(y, m, d, h).toISOString();

test('arrival text', () => {
  assert.equal(arrivalText(at(2026, 11, 20), NOW), '도착했어요');
  assert.equal(arrivalText(at(2026, 11, 22, 20), NOW), '오늘 도착');
  assert.equal(arrivalText(at(2026, 11, 25), NOW), '3일 뒤 도착');
  assert.equal(arrivalText(at(2027, 2, 22), NOW), '3월 22일 도착');
});

test('how long ago', () => {
  assert.equal(agoText(new Date(NOW - 3600_000).toISOString(), NOW), '오늘');
  assert.equal(agoText(new Date(NOW - 3 * 86400_000).toISOString(), NOW), '3일 전');
  assert.equal(agoText(new Date(NOW - 14 * 86400_000).toISOString(), NOW), '2주 전');
  assert.equal(agoText(new Date(NOW - 92 * 86400_000).toISOString(), NOW), '3달 전');
});

test('groups', () => {
  const c = (id, extra) => ({ id, opensAt: '2027-01-01', openedAt: null, due: false, ...extra });
  const g = groupCapsules([c('a', { due: true }), c('b', { opensAt: '2027-02-01' }), c('c', { opensAt: '2027-01-05' }), c('d', { openedAt: '2026-12-01' })]);
  assert.deepEqual(g.arrived.map(x => x.id), ['a']);
  assert.deepEqual(g.waiting.map(x => x.id), ['c', 'b']);
  assert.deepEqual(g.opened.map(x => x.id), ['d']);
});
