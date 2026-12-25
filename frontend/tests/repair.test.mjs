import assert from 'node:assert/strict';
import test from 'node:test';
import { sessionOf, VERDICT } from '../src/utils/repair.ts';

test('a repair is one item of study, right when it held', () => {
  assert.deepEqual(sessionOf({ passed: true }, 75.4), { total: 1, correct: 1, seconds: 75 });
  assert.deepEqual(sessionOf({ passed: false }, -3), { total: 1, correct: 0, seconds: 0 });
  assert.equal(sessionOf({ passed: true }, 10 ** 9).seconds, 86_400);
});

test('every verdict has words', () => {
  for (const key of ['good', 'partly', 'no']) assert.ok(VERDICT[key].title && VERDICT[key].note);
});
