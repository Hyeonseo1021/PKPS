import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answered, board, corrected, newTownState, PEOPLE, PERSON_IDS, runTown, sceneFor, spoken, trainAt, unspoken } from '../src/utils/simTown.ts';

const says = (s, id, act, thing, count = 1, said = 'Can you?') => answered(spoken(s, id, said), id, { reply: 'Sure.', act, items: thing ? [{ thing, count }] : [] });

test('what was asked for is handed over and paid', () => {
  const s = says(newTownState(), 'mia', 'sell', 'coffee', 2);
  assert.deepEqual([s.money, s.bag.map(b => b.id)], [24, ['coffee', 'coffee']]);
  assert.ok(s.reached.includes('buy'));
  const back = says(s, 'mia', 'refund', 'coffee');
  assert.ok(back.money === 27 && back.bag.length === 1 && back.reached.includes('back'));
  assert.equal(says(newTownState(), 'mia', 'refund', 'cake').money, 30);
  const both = answered(newTownState(), 'mia', { reply: 'Sure.', act: 'sell', items: [{ thing: 'tea', count: 2 }, { thing: 'cake', count: 1 }] });
  assert.equal(both.talks.mia.at(-1).text, "Here you go, two teas and a slice of cake. That's $9. Thank you!");
  assert.deepEqual([both.money, both.bag.length, both.log[0].text], [21, 3, '차 2개, 케이크, $9에 샀어요.']);
});

test('nothing is sold that is not there or not paid for', () => {
  assert.equal(says(newTownState(), 'mia', 'sell', 'guitar').bag.length, 0);
  const poor = says(newTownState(), 'omar', 'sell', 'guitar');
  assert.ok(poor.bag.length === 0 && poor.money === 30);
  const deal = says(says(says(newTownState(), 'omar', 'cut'), 'omar', 'cut'), 'omar', 'sell', 'guitar');
  assert.deepEqual([deal.money, deal.reached], [1, ['deal']]);
});

test('Lily goes where she is told, right or wrong', () => {
  let s = runTown(says(newTownState(), 'lily', 'walk', 'shop'), 10);
  assert.ok(s.lily.at === 'shop' && !s.reached.includes('guide'));
  s = runTown(says(s, 'lily', 'walk', 'station'), 1);
  assert.equal(s.lily.at, null);
  assert.ok(runTown(s, 10).reached.includes('guide'));
});

test('a train takes only those with its ticket', () => {
  assert.deepEqual([trainAt(600)?.to, trainAt(631)?.to, trainAt(610)], ['riverside', 'lakeside', null]);
  const s = { ...says(newTownState(), 'reed', 'sell', 'riverside'), clock: 632 };
  assert.ok(!board(s).reached.includes('train') && board(s).bag.length === 1);
  const on = board({ ...s, clock: 601 });
  assert.ok(on.reached.includes('train') && on.bag.length === 0);
});

test('the AI is told prices as they are, and a better sentence is kept', () => {
  assert.ok(sceneFor(newTownState(), 'omar').facts.some(f => f.startsWith('guitar: $36, more than')));
  assert.ok(sceneFor(says(newTownState(), 'omar', 'cut'), 'omar').facts.includes('guitar: $29'));
  const s = says(newTownState(), 'mia', 'sell', 'tea'), better = corrected(s, 'mia', 1, { better: 'Hello there!', why: '인사' });
  assert.ok(better.talks.mia[1].better === 'Hello there!' && better.log[0].text.includes('Hello there!'));
  assert.equal(unspoken(s, 'mia', 1).talks.mia.length, 2);
  assert.equal(corrected(s, 'mia', 1, { better: '', why: '' }), s);
  assert.equal(corrected(s, 'mia', 99, { better: 'x', why: '' }), s);
});

test('what is sent keeps to what the backend takes', () => {
  let s = newTownState();
  for (let i = 0; i < 20; i++) s = says(s, 'mia', 'sell', 'tea');
  for (const id of PERSON_IDS) {
    const scene = sceneFor(s, id);
    assert.ok(scene.history.length <= 12 && scene.role.length <= 600 && scene.facts.length <= 20 && scene.facts.every(f => f.length <= 300), id);
    assert.ok([...PEOPLE[id].acts, ...PEOPLE[id].things].every(x => /^[a-z][a-z0-9-]{0,30}$/.test(x.id)));
    assert.ok(PEOPLE[id].acts.every(a => a.when.length <= 300));
  }
});

test('a new morning fills an empty purse', () => {
  const s = runTown({ ...newTownState(), money: 1, cut: true, clock: 1259 }, 6);
  assert.ok(s.money === 30 && !s.cut && s.clock < 600);
});

test('one thing is changed for another, and the difference paid', () => {
  const s = says(says(newTownState(), 'mia', 'sell', 'iced-coffee'), 'mia', 'swap', 'coffee');
  assert.deepEqual([s.money, s.bag.map(b => b.id)], [27, ['coffee']]);
  assert.equal(s.talks.mia.at(-1).text, "No problem! Here's a hot coffee instead. And here's $1 back.");
  assert.equal(says(newTownState(), 'mia', 'swap', 'coffee').bag.length, 0);
  assert.equal(says(s, 'mia', 'swap', 'cake').money, 25);
  for (const named of [['iced-coffee', 'coffee'], ['coffee', 'iced-coffee']]) {
    const both = answered(says(newTownState(), 'mia', 'sell', 'iced-coffee'), 'mia', { reply: '', act: 'swap', items: named.map(thing => ({ thing, count: 1 })) });
    assert.deepEqual(both.bag.map(b => b.id), ['coffee']);
  }
});

test('Lily goes to the last place named, and people say what really happens', () => {
  const s = answered(newTownState(), 'lily', { reply: '?', act: 'walk', items: [{ thing: 'shop', count: 1 }, { thing: 'station', count: 1 }] });
  assert.ok(s.lily.to === 'station' && s.talks.lily.at(-1).text.includes('the station'));
  assert.ok(says(newTownState(), 'omar', 'sell', 'guitar').talks.omar.at(-1).text.includes('you only have $30'));
  assert.equal(says(newTownState(), 'mia', 'none').talks.mia.at(-1).text, 'Sure.');
});

test('the price comes down only for those who ask nicely', () => {
  const asks = said => says(newTownState(), 'omar', 'cut', undefined, 1, said).cut;
  assert.ok(asks('I only have 30 dollars. Could you give me a discount?') && asks('A little cheaper, please'));
  assert.ok(!asks('It is too expensive, idiot') && !asks('It is too expensive') && !asks('Give me a discount, stupid'));
});
