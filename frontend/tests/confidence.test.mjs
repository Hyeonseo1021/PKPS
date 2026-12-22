import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calibrate, emptyTotals, needleAngle, tally } from '../src/utils/confidence.ts';

const rows = (level, right, wrong) => [...Array(right).fill({ confidence: level, correct: true }), ...Array(wrong).fill({ confidence: level, correct: false })];

test('tally skips unrated answers and adds to earlier totals', () => {
  const t = tally([...rows('sure', 2, 1), { confidence: null, correct: false }]);
  assert.deepEqual(t.sure, { n: 3, correct: 2 });
  assert.equal(t.maybe.n, 0);
  const more = tally(rows('sure', 1, 0), t);
  assert.deepEqual(more.sure, { n: 4, correct: 3 });
  assert.deepEqual(t.sure, { n: 3, correct: 2 });
});

test('needs a few rated answers', () => {
  assert.equal(calibrate(tally(rows('sure', 1, 1))), null);
  assert.equal(calibrate(emptyTotals()), null);
});

test('overconfident, well calibrated and underconfident', () => {
  const over = calibrate(tally(rows('sure', 2, 8)));
  assert.ok(over.bias < -0.15);
  assert.match(over.verdict, /의심/);
  const good = calibrate(tally([...rows('sure', 9, 1), ...rows('guess', 1, 3)]));
  assert.ok(Math.abs(good.bias) <= 0.15);
  assert.match(good.verdict, /정확/);
  const under = calibrate(tally(rows('guess', 8, 2)));
  assert.ok(under.bias > 0.15);
  assert.equal(under.levels.find(l => l.level === 'guess').rate, 0.8);
  assert.equal(under.levels.find(l => l.level === 'sure').rate, null);
});

test('needle stays on the dial', () => {
  assert.equal(needleAngle(0), 0);
  assert.equal(needleAngle(-0.9), -90);
  assert.equal(needleAngle(0.15), 45);
  assert.equal(needleAngle(-0.15), -45);
});
