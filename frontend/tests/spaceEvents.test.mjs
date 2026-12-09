import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RULES, cometPick, eclipseTarget, emptyMemory, forToday, forgottenRecords, markShown, nextEvent, pendingMisses, previewEvent, updateMisses,
} from '../src/utils/spaceEvents.ts';

const NOW = new Date(2026, 11, 8, 15, 0).getTime();
const DAY = 86_400_000;
const day = offset => { const d = new Date(NOW + offset * DAY); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const note = (id, extra = {}) => ({ id, moonId: 'm1', title: `기록 ${id}`, summary: '', content: '', tags: [], understandingLevel: 50,
  createdAt: new Date(NOW - 2 * DAY).toISOString(), updatedAt: '', nextReviewDate: day(3), ...extra });
const planets = [{ id: 'p1', name: '머신러닝', moons: [{ id: 'm1' }] }, { id: 'p2', name: '생물', moons: [{ id: 'm2' }] }];
const never = () => 0.99;
const always = () => 0;

test('forgotten notes are a week overdue or never reviewed for three weeks; memos never', () => {
  const records = [
    note('a', { nextReviewDate: day(-10) }),
    note('b', { nextReviewDate: day(-3) }),
    note('c', { nextReviewDate: null, createdAt: new Date(NOW - 30 * DAY).toISOString() }),
    note('d', { nextReviewDate: day(-20), sourceType: 'Memo' }),
    note('e', { nextReviewDate: day(-8) }),
  ];
  // Longest neglected first: c has gone 30 days without any review.
  assert.deepEqual(forgottenRecords(records, NOW).map(r => r.id), ['c', 'a']);
  assert.deepEqual(forgottenRecords(records, NOW, 5).map(r => r.id), ['c', 'a', 'e']);
});

test('eclipse picks the planet with the most due notes, at least three', () => {
  const due = id => note(id, { nextReviewDate: day(0) });
  assert.equal(eclipseTarget(planets, [due('a'), due('b')], NOW), null);
  const result = eclipseTarget(planets, [due('a'), due('b'), due('c'), note('x', { moonId: 'm2', nextReviewDate: day(0) })], NOW);
  assert.equal(result.planet.id, 'p1');
  assert.equal(result.due, 3);
});

test('comet picks three distinct notes and two terms', () => {
  let seed = 0.1;
  const rand = () => (seed = (seed * 7.3) % 1);
  const picked = cometPick([note('a'), note('b'), note('c'), note('d', { sourceType: 'Memo' }), note('e')],
    [{ id: 't1' }, { id: 't2' }, { id: 't3' }], rand);
  assert.equal(new Set(picked.recordIds).size, 3);
  assert.ok(!picked.recordIds.includes('d'));
  assert.equal(picked.termIds.length, 2);
});

test('misses: wrong items remembered, right ones cleared, duplicates shown once', () => {
  let memory = emptyMemory(NOW);
  memory = updateMisses(memory, [{ kind: 'record', id: 'a', correct: false }, { kind: 'term', id: 't', correct: false }], NOW);
  memory = updateMisses(memory, [{ kind: 'record', id: 'a', correct: false }, { kind: 'term', id: 't', correct: true }], NOW + 1);
  assert.deepEqual(pendingMisses(memory).map(m => `${m.kind}:${m.id}`), ['record:a']);
});

test('counters reset on a new day', () => {
  const memory = markShown(emptyMemory(NOW), 'comet', NOW);
  assert.equal(memory.shownToday.comet, 1);
  assert.deepEqual(forToday(memory, NOW + DAY).shownToday, {});
});

test('event priority: eclipse, then meteor, then black hole, then comet by chance', () => {
  const dueNotes = ['a', 'b', 'c'].map(id => note(id, { nextReviewDate: day(0) }));
  const ctx = { records: dueNotes, terms: [], planets, memory: emptyMemory(NOW), now: NOW, rand: always };
  assert.equal(nextEvent(ctx).kind, 'eclipse');

  let memory = markShown(emptyMemory(NOW), 'eclipse', NOW - RULES.minGap);
  memory = updateMisses(memory, ['a', 'b', 'c', 'd'].map(id => ({ kind: 'record', id, correct: false })), NOW);
  const meteor = nextEvent({ ...ctx, memory });
  assert.equal(meteor.kind, 'meteor');
  assert.deepEqual(meteor.recordIds.sort(), ['a', 'b', 'c', 'd']);

  const old = [note('x', { nextReviewDate: day(-9) }), note('y')];
  const blackhole = nextEvent({ ...ctx, records: old, memory: emptyMemory(NOW) });
  assert.equal(blackhole.kind, 'blackhole');
  assert.deepEqual(blackhole.recordIds, ['x']);

  const fresh = [note('x'), note('y')];
  assert.equal(nextEvent({ ...ctx, records: fresh, rand: never }), null);
  const comet = nextEvent({ ...ctx, records: fresh, rand: always });
  assert.equal(comet.kind, 'comet');
  assert.equal(comet.expiresAt, NOW + RULES.cometDuration);
});

test('events keep a gap and a daily cap', () => {
  const fresh = [note('x'), note('y')];
  const ctx = { records: fresh, terms: [], planets, now: NOW, rand: always };
  assert.equal(nextEvent({ ...ctx, memory: markShown(emptyMemory(NOW), 'comet', NOW - 60_000) }), null);
  let memory = emptyMemory(NOW);
  for (const kind of ['eclipse', 'blackhole', 'meteor', 'comet']) memory = markShown(memory, kind, NOW - DAY / 2);
  assert.equal(nextEvent({ ...ctx, memory }), null);
});

test('previews work with or without fitting material', () => {
  const ctx = { records: [note('a'), note('b')], terms: [], planets, memory: emptyMemory(NOW), now: NOW, rand: always };
  for (const kind of ['comet', 'blackhole', 'meteor', 'eclipse']) {
    const event = previewEvent(kind, ctx);
    assert.equal(event.kind, kind);
  }
  assert.deepEqual(previewEvent('blackhole', ctx).recordIds, ['a', 'b']);
  assert.equal(previewEvent('eclipse', ctx).planetId, 'p1');
  assert.equal(previewEvent('eclipse', { ...ctx, planets: [] }).planetId, undefined);
});
