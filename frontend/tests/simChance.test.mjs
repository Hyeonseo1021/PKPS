import { test } from 'node:test';
import assert from 'node:assert/strict';
import { average, expected, hills, newChanceState, pour, ROWS, runChance, setPin, sweep } from '../src/utils/simChance.ts';

const drop = (count, right = 50, s = newChanceState()) => { s = pour(s, { right }, count); while (s.waiting || s.balls.length) s = runChance(s, { right }, 0.05); return s; };

test('every ball lands in a bin, and many make a bell in the middle', () => {
  const s = drop(600);
  assert.equal(s.bins.reduce((a, b) => a + b, 0), 600);
  assert.ok(s.reached.includes('bell') && Math.abs(average(s) - ROWS / 2) < 0.3);
  assert.ok(drop(10).reached.includes('few') && !drop(10).reached.includes('bell'));
});

test('the hill stands where rows times chance says', () => {
  const s = drop(600, 75);
  assert.ok(Math.abs(average(s) - 9) < 0.3 && s.reached.includes('lean') && !s.reached.includes('bell'));
  assert.ok(Math.abs(expected(newChanceState(), 75).reduce((sum, p, i) => sum + p * i, 0) - 9) < 1e-9);
});

test('a pile from two different tilts counts for neither', () => {
  const s = drop(500, 80, drop(200, 50));
  assert.ok(s.tilt === null && !s.reached.includes('lean'));
  assert.equal(drop(400, 80, sweep(s)).tilt, 80);
});

test('pins that send balls apart make two hills', () => {
  let s = newChanceState();
  for (let row = 1; row < 6; row++) s = setPin(setPin(s, row, 0, 'left'), row, row, 'right');
  s = drop(800, 50, s);
  assert.ok(s.reached.includes('two') && !s.reached.includes('bell') && hills(s.bins).length === 2);
  assert.equal(setPin(s, 3, 9, 'left'), s);
  assert.equal(Object.keys(setPin(s, 1, 0, 'coin').set).length, 9);
});
