import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyAt, FLOORS, letGo, moving, MOST_BODIES, newMotionState, pick, raised, runMotion, slope, speedOf, START_SETTING, THINGS } from '../src/utils/simMotion.ts';

const put = (kind, x, y, vx = 0, vy = 0, setting = {}, from = newMotionState()) => letGo(pick(from, kind, x, y), { ...START_SETTING, ...setting }, vx, vy);
const go = (s, setting, seconds) => runMotion(s, { ...START_SETTING, ...setting }, seconds);
const landing = (kind, setting) => { let s = put(kind, 22, 15, 0, 0, setting); while (!s.log.length) s = go(s, setting, 1 / 60); return s.time; };

test('a fall takes as long as the formula says, whatever the weight, unless there is air', () => {
  const bare = { air: false };
  assert.ok(Math.abs(landing('steel', bare) - Math.sqrt((2 * 14.4) / 9.8)) < 0.03);
  assert.ok(Math.abs(landing('paper', bare) - landing('steel', bare)) < 0.04);
  assert.ok(landing('paper', {}) > 1.8 * landing('steel', {}));
  assert.ok(landing('steel', { air: false, gravity: 'moon' }) > 2.3 * landing('steel', bare));
});

test('only a paper ball without air counts as falling together', () => {
  assert.ok(go(put('paper', 22, 12), { air: false }, 3).reached.includes('together'));
  assert.ok(!go(put('paper', 22, 12), {}, 12).reached.includes('together'));
});

test('a throw goes farthest at about 45 degrees', () => {
  const range = degrees => {
    const a = (degrees * Math.PI) / 180, setting = { air: false, gravity: 'earth' };
    let s = put('steel', 18, 0.65, 8.5 * Math.cos(a), 8.5 * Math.sin(a), setting);
    while (!s.log.length && s.time < 5) s = go(s, setting, 1 / 60);
    return Number(s.log[0].text.match(/([\d.]+) m를 날아/)[1]);
  };
  assert.ok(range(45) > range(25) && range(45) > range(65));
  assert.ok(Math.abs(range(45) - 72.25 / 9.8) < 0.7);
});

test('energy is kept without air and grip, and never made', () => {
  const setting = { air: false, floor: 'ice', gravity: 'earth' };
  for (const kind of Object.keys(THINGS)) for (const floor of Object.keys(FLOORS)) for (const air of [true, false]) {
    const now = { ...setting, floor, air };
    let s = put(kind, 6, 10, 0, 0, now);
    const start = s.bodies[0].energy;
    for (let i = 0; i < 20; i++) { s = go(s, now, 0.5); assert.ok(moving(s.bodies[0]) + raised(s.bodies[0], now) <= start * 1.01, `${kind} ${floor}`); }
  }
});

test('a box crosses to the other hill on ice, not on wood', () => {
  const crosses = floor => go(put('box', 4, 9.8, 0, 0, { floor, air: false }), { floor, air: false }, 25).reached.includes('across');
  // The top of the hill is almost flat, so it is let go a little way down.
  const from = floor => go(put('box', 7, 8.4, 0, 0, { floor, air: false }), { floor, air: false }, 25);
  assert.ok(from('ice').reached.includes('across'));
  assert.ok(!from('wood').reached.includes('across') && !crosses('wood'));
});

test('a box stays on a steep hill only where the floor grips', () => {
  const rest = floor => go(put('box', 10, 6, 0, 0, { floor }), { floor }, 6);
  assert.ok(Math.abs(slope(10)) > 0.8);
  assert.ok(rest('rubber').reached.includes('hold'));
  assert.ok(!rest('wood').reached.includes('hold') && speedOf(rest('ice').bodies[0]) > 1);
});

test('equal balls hand over their speed, a heavy one keeps it', () => {
  const hit = kind => go(put(kind, 19, 0.7, 8, 0, {}, put('rubber', 22, 0.6)), {}, 0.6);
  assert.ok(hit('rubber').reached.includes('handover'));
  const heavy = hit('steel');
  assert.ok(!heavy.reached.includes('handover') && heavy.log.some(l => l.id === 'hit'));
  assert.ok(heavy.bodies.find(b => b.kind === 'rubber').vx > heavy.bodies.find(b => b.kind === 'steel').vx);
});

test('things are picked up again, kept inside, and the oldest goes when there are too many', () => {
  let s = put('steel', 20, 5);
  assert.equal(pick(s, 'paper', 20, 5).bodies.length, 1);
  for (let i = 0; i < 20; i++) s = go(put('rubber', 2 + i * 1.8, 14, i % 2 ? 15 : -15, 9, {}, s), {}, 0.3);
  s = go(s, {}, 8);
  assert.equal(s.bodies.length, MOST_BODIES);
  assert.ok(s.bodies.every(b => b.x > 0 && b.x < 40 && b.y > 0 && Number.isFinite(b.y)));
  assert.equal(bodyAt(newMotionState(), 1, 1), null);
});
