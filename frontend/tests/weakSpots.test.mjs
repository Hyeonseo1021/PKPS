import assert from 'node:assert/strict';
import test from 'node:test';
import { findWeakSpots } from '../src/utils/weakSpots.ts';

const now = new Date(2026, 11, 15, 12).getTime();
const note = (id, extra = {}) => ({ id, moonId: 'm', title: id, summary: '', content: '', tags: [], understandingLevel: 80, createdAt: '2026-12-01', updatedAt: '2026-12-01', ...extra });
const term = (id, extra = {}) => ({ id, planetId: 'p', term: id, definition: '', createdAt: '2026-12-01', updatedAt: '2026-12-01', ...extra });

test('strong, fresh items are not weak', () => {
  assert.deepEqual(findWeakSpots([note('ok', { easeFactor: 2.5, nextReviewDate: '2026-12-16' })], [term('t')], [], now), []);
});

test('each reason is named and weaker items come first', () => {
  const spots = findWeakSpots([
    note('low', { understandingLevel: 30 }),
    note('slip', { easeFactor: 1.9 }),
    note('late', { nextReviewDate: '2026-12-05' }),
    note('missed'),
    note('memo', { sourceType: 'Memo', understandingLevel: 0 }),
  ], [term('t1', { easeFactor: 2.0 })], [
    { kind: 'record', id: 'missed', at: now - 1000 },
    { kind: 'record', id: 'missed', at: now - 2000 },
  ], now);
  const byId = Object.fromEntries(spots.map(s => [s.id, s]));
  assert.deepEqual(byId.low.reasons, ['이해도 30%']);
  assert.deepEqual(byId.slip.reasons, ['자꾸 헷갈림']);
  assert.deepEqual(byId.late.reasons, ['10일 밀림']);
  assert.deepEqual(byId.missed.reasons, ['최근 2번 틀림']);
  assert.equal(byId.t1.kind, 'term');
  assert.equal(byId.memo, undefined);
  assert.equal(spots[0].id, 'missed');
  for (let i = 1; i < spots.length; i++) assert.ok(spots[i - 1].score >= spots[i].score);
});

test('a little overdue or slightly low understanding alone is not weak', () => {
  assert.deepEqual(findWeakSpots([note('a', { nextReviewDate: '2026-12-14' }), note('b', { understandingLevel: 50 })], [], [], now), []);
});

test('reasons add up and the list is capped', () => {
  const many = Array.from({ length: 12 }, (_, i) => note(`n${i}`, { understandingLevel: 10 }));
  assert.equal(findWeakSpots(many, [], [], now, 5).length, 5);
  const [both] = findWeakSpots([note('x', { understandingLevel: 40, easeFactor: 1.8 })], [], [], now);
  assert.deepEqual(both.reasons, ['이해도 40%', '자꾸 헷갈림']);
});

test('a weak-spot session uses exactly the chosen items, in order', async () => {
  const { recordsInScope, termsInScope } = await import('../src/utils/practice.ts');
  const records = [note('a'), note('b'), note('gone-memo', { sourceType: 'Memo' })];
  const terms = [term('t1'), term('t2')];
  const scope = { kind: 'weak', recordIds: ['b', 'missing', 'a', 'gone-memo'], termIds: ['t2'] };
  assert.deepEqual(recordsInScope(scope, records, [], now).map(r => r.id), ['b', 'a']);
  assert.deepEqual(termsInScope(scope, terms, records, now).map(t => t.id), ['t2']);
});

test('misses stored on notes and cards feed weak spots', async () => {
  const { missesFromItems } = await import('../src/utils/spaceEvents.ts');
  const misses = missesFromItems(
    [note('a', { missCount: 2, missedAt: '2026-12-15T01:00:00Z' }), note('b'), note('m', { sourceType: 'Memo', missCount: 3 })],
    [term('t', { missCount: 1, missedAt: 'nonsense' })],
  );
  assert.deepEqual(misses.map(m => `${m.kind}:${m.id}`), ['record:a', 'record:a', 'term:t']);
  assert.equal(misses[2].at, 0);
  const [spot] = findWeakSpots([note('a', { missCount: 2 })], [], missesFromItems([note('a', { missCount: 2 })], []), now);
  assert.deepEqual(spot.reasons, ['최근 2번 틀림']);
});
