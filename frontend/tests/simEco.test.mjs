import { test } from 'node:test';
import assert from 'node:assert/strict';
import { count, grassShare, growth, meanCoat, newEcoState, noticedFrom, release, removeAt, runEco, START_CLIMATE } from '../src/utils/simEco.ts';

const SPOTS = [[8, 6], [30, 6], [20, 12], [8, 18], [32, 18], [14, 12]];
const put = (s, kind, times) => { for (let i = 0; i < times; i++) s = release(s, kind, ...SPOTS[i % 6], kind === 'rabbit' ? 5 : 2); return s; };
const land = (rabbits, foxes, seed) => put(put(newEcoState(seed), 'rabbit', rabbits), 'fox', foxes);
/** Runs on until something has been brought about, or gives up. */
const until = (s, climate, goal, days) => { for (let i = 0; i < days && !s.reached.includes(goal); i += 10) s = runEco(s, climate, 10); return s; };

test('left alone the land only grows grass', () => {
  const s = runEco(newEcoState(), START_CLIMATE, 40);
  assert.deepEqual([s.animals.length, s.reached.length, s.log.length], [0, 0, 0]);
  assert.ok(grassShare(s) > 0.95);
});

test('grass likes rain and warmth, and withers in a drought', () => {
  assert.ok(growth({ rain: 50, temp: 20 }) > growth({ rain: 20, temp: 20 }));
  assert.ok(growth({ rain: 50, temp: 20 }) > growth({ rain: 50, temp: -5 }) && growth({ rain: 50, temp: -5 }) > 0);
  assert.ok(growth({ rain: 0, temp: 20 }) < 0);
});

test('without foxes rabbits outgrow the grass and crash', () => {
  const s = until(land(2, 0), START_CLIMATE, 'crash', 100);
  assert.ok(s.reached.includes('crash'));
  assert.ok(Math.max(...s.history.map(p => p.rabbits)) > 2 * count(s, 'rabbit'));
});

test('foxes and rabbits can live together, rising and falling in turn', () => {
  const s = until(land(2, 1), START_CLIMATE, 'balance', 200);
  assert.ok(s.reached.includes('balance'));
  const foxes = runEco(s, START_CLIMATE, 80).history.map(p => p.foxes);
  assert.ok(Math.max(...foxes) > 1.5 * Math.min(...foxes));
});

test('a drought reaches the foxes, which never eat grass', () => {
  const s = until(runEco(land(6, 2), START_CLIMATE, 30), { rain: 0, temp: 18 }, 'chain', 120);
  assert.ok(s.reached.includes('chain') && !s.reached.includes('foxless'));
  assert.equal(count(s, 'fox'), 0);
});

test('foxes starve where rabbits are too few, and the rabbits are left', () => {
  const s = until(land(1, 5), { rain: 15, temp: 5 }, 'foxless', 200);
  assert.ok(s.reached.includes('foxless') && count(s, 'rabbit') > 0);
});

test('on snow a herd turns white over generations, but only when foxes hunt', () => {
  assert.ok(noticedFrom(1, 1) < noticedFrom(0, 1) / 2 && noticedFrom(0, 0) < noticedFrom(1, 0) / 2);
  const winter = { rain: 50, temp: -5 };
  assert.ok(until(runEco(land(6, 1), START_CLIMATE, 15), winter, 'white', 250).reached.includes('white'));
  assert.ok(meanCoat(runEco(land(6, 0), winter, 150)) < 0.5);
});

test('animals can be taken away again, and nothing leaves the land', () => {
  const s = runEco(land(3, 1), START_CLIMATE, 20);
  assert.ok(s.animals.every(a => a.x >= 0 && a.x < 40 && a.y >= 0 && a.y < 24));
  assert.ok(removeAt(s, s.animals[0].x, s.animals[0].y).animals.length < s.animals.length);
});
