import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAP, changedMarket, closeStall, DAY, meanPrice, newMarketState, runMarket, START_MARKET } from '../src/utils/simMarket.ts';

const go = (s, change, days) => { const set = { ...START_MARKET, ...change }; for (let i = 0; i < days * DAY * 10; i++) s = runMarket(s, set, 0.1); return s; };
const seeds = [17, 4, 23];
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
const price = s => mean(s.days.slice(-5).map(d => d.price));

test('prices that start apart come together by themselves', () => {
  for (const seed of seeds) { const s = go(newMarketState(seed), {}, 30); assert.ok(s.reached.includes('settle') && s.days.at(-1).spread < 0.15, String(seed)); }
});

test('dearer apples cost more, fuller purses bring new stalls', () => {
  assert.ok(mean(seeds.map(n => price(go(newMarketState(n), { cost: 1000 }, 40)))) > 1.15 * mean(seeds.map(n => price(go(newMarketState(n), {}, 40)))));
  for (const seed of seeds) assert.ok(go(go(newMarketState(seed), {}, 8), { purse: 190 }, 30).reached.includes('enter'), String(seed));
});

test('a price held down leaves people without', () => {
  const runs = seeds.map(seed => go(changedMarket(go(newMarketState(seed), {}, 12), START_MARKET), { rule: 'cap' }, 20));
  assert.ok(runs.every(s => s.stalls.every(o => o.price <= CAP)));
  assert.ok(runs.every(s => s.reached.includes('cap')));
});

test('a lone stall asks far more and sells to few', () => {
  for (const seed of seeds) {
    let s = go(newMarketState(seed), {}, 12);
    for (const o of s.stalls.slice(1)) s = closeStall(s, o.spot);
    s = go(s, {}, 30);
    assert.ok(s.stalls.length === 1 && s.reached.includes('mono') && meanPrice(s) > 1500, String(seed));
  }
});

test('a tax ends up partly in the price, and is only told after ten days', () => {
  const set = changedMarket(go(newMarketState(17), {}, 15), START_MARKET);
  assert.ok(!go(set, { rule: 'tax' }, 8).reached.includes('tax'));
  const s = go(set, { rule: 'tax' }, 11);
  assert.ok(s.reached.includes('tax') && s.days.at(-1).price > set.before.price);
});

test('a street where everyone gave up does not stay empty', () => {
  for (const seed of seeds) { const s = go(newMarketState(seed), { cost: 1000 }, 60); assert.ok(s.days.slice(-15).some(d => d.stalls > 0), String(seed)); }
});
