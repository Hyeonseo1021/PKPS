import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOX, newMatterState, PARTICLES, runMatter } from '../src/utils/simMatter.ts';

const go = (s, heat, lid, seconds) => { for (let i = 0; i < seconds * 15; i++) s = runMatter(s, { heat, lid }, 1 / 15); return s; };

test('the same particles are solid when cold, liquid when warm, gas when hot, and go back again', () => {
  const cold = go(newMatterState(), 8, 18, 10);
  assert.deepEqual([cold.seen, cold.reached.length], ['solid', 0]);
  const warm = go(cold, 35, 18, 14);
  assert.equal(warm.seen, 'liquid');
  const hot = go(warm, 80, 18, 16);
  assert.equal(hot.seen, 'gas');
  assert.ok(Math.abs(hot.heat - 80) < 10);
  const squeezed = go(hot, 80, 8, 14);
  assert.ok(squeezed.reached.includes('press') && squeezed.pressure > 1.8 * hot.pressure, `${hot.pressure} ${squeezed.pressure}`);
  assert.ok(go(hot, 10, 18, 25).reached.includes('cool'));
});

test('colours mix in a gas, not in a solid, and nothing leaves the box', () => {
  assert.ok(go(newMatterState(), 8, 18, 20).mixed < 0.2);
  const s = go(newMatterState(), 90, 14, 45);
  assert.ok(s.reached.includes('mix'), String(s.mixed));
  for (let i = 0; i < PARTICLES; i++) assert.ok(s.p[i * 4] >= 0 && s.p[i * 4] <= BOX.w && s.p[i * 4 + 1] >= 0 && s.p[i * 4 + 1] <= s.lid);
});
