import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankOf, reviewScore } from '../src/utils/crew.ts';

test('versions climb with points', () => {
  assert.deepEqual(rankOf(0), { name: 'v0.1', index: 0, next: { name: 'v0.5', left: 6 } });
  assert.equal(rankOf(6).name, 'v0.5');
  assert.equal(rankOf(31).name, 'v1.0');
  assert.equal(rankOf(200).name, 'v4.0');
  assert.equal(rankOf(200).next, null);
});

test('review score from the lesson', () => {
  const s = (wrong, verdict) => ({ wrong, verdict });
  assert.equal(reviewScore({ caught: 1, errors: 1, passed: true, sentences: [s(false, null), s(true, 'good')] }), 5);
  assert.equal(reviewScore({ caught: 1, errors: 1, passed: true, sentences: [s(true, 'partly')] }), 4);
  assert.equal(reviewScore({ caught: 1, errors: 2, passed: false, sentences: [] }), 3);
  assert.equal(reviewScore({ caught: 0, errors: 2, passed: false, sentences: [] }), 2);
});
