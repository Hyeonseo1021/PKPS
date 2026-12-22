import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dockingPassed, dockingScore, shuffledOrder } from '../src/utils/docking.ts';

test('shuffle keeps every step and never leaves them in order', () => {
  for (let seed = 1; seed < 50; seed++) {
    let s = seed;
    const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const order = shuffledOrder(5, rand);
    assert.deepEqual([...order].sort(), [0, 1, 2, 3, 4]);
    assert.ok(order.some((v, i) => v !== i));
  }
  assert.deepEqual(shuffledOrder(4, () => 0.999999), [1, 2, 3, 0]);
  assert.deepEqual(shuffledOrder(1), [0]);
});

test('scores', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(dockingScore), [5, 4, 3, 3, 2, 2]);
  assert.equal(dockingPassed(1), true);
  assert.equal(dockingPassed(2), false);
});
