import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FULL, newGridState, runGrid, touchGap, watts } from '../src/utils/simGrid.ts';

const lay = (...steps) => steps.reduce((s, [gap, kind]) => touchGap(s, gap, kind), newGridState());
const go = (s, seconds) => { for (let i = 0; i < seconds * 10; i++) s = runGrid(s, 0.1); return s; };
const bulb = (s, gap = '5,1,d') => watts(s.parts[gap]);
const CLOSED = ['3,1,r', 'wire'], SIDE = ['4,1,d', 'bulb'];

test('nothing flows until the way round is closed', () => {
  assert.equal(bulb(newGridState()), 0);
  const s = go(lay(CLOSED), 0.1);
  assert.ok(Math.abs(bulb(s) / FULL - 1) < 0.03 && s.reached.includes('light'));
});

test('in a row bulbs share the voltage, side by side each has all of it', () => {
  const row = go(lay(['3,1,r', 'bulb']), 0.1), side = go(lay(CLOSED, SIDE), 0.1);
  assert.ok(bulb(row) < FULL * 0.3 && row.reached.includes('series'));
  assert.ok(bulb(side) > FULL * 0.85 && bulb(side, '4,1,d') > FULL * 0.85 && side.reached.includes('parallel'));
  assert.ok(Math.abs(side.parts['2,1,d'].amps) > 1.8 * Math.abs(go(lay(CLOSED), 0.1).parts['2,1,d'].amps));
});

test('a switch in one branch leaves the other lit', () => {
  const s = touchGap(lay(CLOSED, SIDE, ['4,1,r', 'switch']), '4,1,r', 'switch');
  assert.ok(bulb(s) === 0 && bulb(s, '4,1,d') > FULL * 0.9 && s.reached.includes('switch'));
});

test('batteries against each other cancel; the same way round they burn the bulb', () => {
  const against = lay(CLOSED, ['3,2,r', 'battery']);
  assert.ok(bulb(against) < 0.01);
  const s = go(touchGap(against, '3,2,r', 'battery'), 5);
  assert.ok(s.reached.includes('burn') && s.parts['5,1,d'].broken && bulb(s) === 0);
  assert.ok(!touchGap(s, '5,1,d', 'bulb').parts['5,1,d'].broken);
});

test('a short circuit ruins the battery, and a used one runs flat', () => {
  const s = go(lay(CLOSED, ['4,1,d', 'wire']), 6);
  assert.ok(s.reached.includes('short') && s.parts['2,1,d'].broken);
  const flat = go(lay(CLOSED), 260);
  assert.ok(flat.parts['2,1,d'].charge < 0.03 && bulb(flat) < FULL * 0.2);
});
