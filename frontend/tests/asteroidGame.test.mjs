import assert from 'node:assert/strict';
import test from 'node:test';
import { answerForms, buildDeck, GROUND, newGame, shoot, SHIELD, step } from '../src/utils/asteroidGame.ts';

const seq = (...values) => { let i = 0; return () => values[i++ % values.length]; };
const term = (id, extra = {}) => ({ id, term: `word${id}`, definition: `meaning ${id}`, nextReviewDate: '2099-01-01', ...extra });

test('missed and due terms come first; empty ones are left out', () => {
  const deck = buildDeck([term('a'), term('b', { missCount: 2 }), term('c', { nextReviewDate: '2026-12-01' }), term('d', { definition: ' ' })], '2026-12-21', () => 0.5);
  assert.deepEqual(deck.slice(0, 2).map(c => c.termId).sort(), ['b', 'c']);
  assert.deepEqual(deck.map(c => c.termId).sort(), ['a', 'b', 'c']);
  assert.deepEqual(deck[2], { termId: 'a', prompt: 'meaning a', answer: 'worda' });
});

test('asteroids appear, fall and the right word shoots the lowest one down', () => {
  const g = newGame([{ termId: '1', prompt: 'p1', answer: 'overfitting' }, { termId: '2', prompt: 'p2', answer: 'overfitting' }]);
  assert.equal(step(g, 1, seq(0.5))[0].kind, 'spawn');
  step(g, 3.5, seq(0.1));
  assert.equal(g.rocks.length, 2);
  const lowest = Math.max(...g.rocks.map(r => r.y));
  const hit = shoot(g, 'Over fitting');
  assert.equal(hit.kind, 'hit');
  assert.equal(hit.rock.y, lowest);
  assert.ok(hit.points > 100);
  assert.equal(shoot(g, 'underfitting').kind, 'miss');
  assert.equal(g.combo, 0);
  assert.equal(shoot(g, 'overfiting').kind, 'hit', 'one typo in a long word still counts');
  assert.equal(g.over, 'won');
  assert.deepEqual(g.results, { 1: true, 2: true });
});

test('a short word needs to be exact', () => {
  const g = newGame([{ termId: '1', prompt: 'p', answer: 'bias' }]);
  step(g, 1);
  assert.equal(shoot(g, 'bais').kind, 'miss');
  assert.equal(shoot(g, 'BIAS').kind, 'hit');
});

test('an asteroid that reaches the planet costs shield, counts as missed and comes back once', () => {
  const g = newGame([{ termId: '1', prompt: 'p', answer: 'x' }]);
  step(g, 1);
  const events = step(g, 20);
  assert.equal(events[0].kind, 'impact');
  assert.equal(g.shield, SHIELD - 1);
  assert.equal(g.results['1'], false);
  assert.equal(g.queue.length + g.rocks.length, 1, 'comes round again');
  for (let t = 0; t < 10; t++) step(g, 5);
  assert.equal(g.queue.length + g.rocks.length, 0, 'but only once');
  assert.equal(g.shield, SHIELD - 2);
  assert.equal(g.over, 'won');
  assert.ok(g.rocks.every(r => r.y < GROUND));
});

test('three impacts and the game is lost', () => {
  const g = newGame(Array.from({ length: 6 }, (_, i) => ({ termId: `${i}`, prompt: 'p', answer: `w${i}` })));
  for (let t = 0; t < 200 && !g.over; t++) step(g, 0.5);
  assert.equal(g.over, 'lost');
  assert.equal(g.shield, 0);
});

test('later asteroids fall faster', () => {
  const g = newGame(Array.from({ length: 10 }, (_, i) => ({ termId: `${i}`, prompt: 'p', answer: `w${i}` })));
  step(g, 1);
  const first = g.rocks[0].fallSeconds;
  for (const r of [...g.rocks]) shoot(g, r.answer);
  for (let i = 0; i < 7; i++) { g.queue.shift(); }
  g.spawnIn = 0;
  step(g, 0.01);
  assert.ok(g.rocks.at(-1).fallSeconds < first);
});

test('a term written in two forms can be typed in either one', () => {
  const has = (answer, typed) => answerForms(answer).some(f => f.toLowerCase().replace(/\s/g, '') === typed);
  for (const answer of ['과적합 (Overfitting)', 'Overfitting(과적합)', '과적합/Overfitting', '과적합, overfitting', '과적합 Overfitting', '과적합 - overfitting']) {
    assert.ok(has(answer, '과적합'), answer);
    assert.ok(has(answer, 'overfitting'), answer);
  }
  assert.deepEqual(answerForms('경사하강법'), ['경사하강법']);
  assert.deepEqual(answerForms('gradient descent'), ['gradient descent']);
  assert.ok(answerForms('L1 규제 (Lasso)').includes('L1 규제'));

  const g = newGame([{ termId: 't1', prompt: '훈련 데이터에만 맞음', answer: '과적합 (Overfitting)' }, { termId: 't2', prompt: '기울기 따라 내려감', answer: 'Gradient Descent(경사하강법)' }]);
  g.rocks = g.queue.splice(0).map((c, i) => ({ ...c, id: i + 1, x: 0.5, y: 0.2, speed: 0.1 }));
  assert.equal(shoot(g, 'overfiting').kind, 'hit');
  assert.equal(shoot(g, '경사하강법').kind, 'hit');
});
