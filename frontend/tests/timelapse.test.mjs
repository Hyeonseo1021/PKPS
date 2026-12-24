import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTimelapse, dayLabel } from '../src/utils/timelapse.ts';

const planets = [{ id: 'p1', name: '머신러닝', moons: [{ id: 'm1', name: '규제' }, { id: 'm2', name: '신경망' }] }, { id: 'p2', name: '영어', moons: [{ id: 'm3', name: '시제' }] }];
const note = (id, moonId, day, u = 50, sourceType) => ({ id, title: id, moonId, createdAt: `${day}T09:00:00Z`, understandingLevel: u, sourceType });

test('days are the days something happened, in order; memos and bad dates are left out', () => {
  const lapse = buildTimelapse(planets, [note('a', 'm1', '2026-12-05'), note('b', 'm3', '2026-12-01'), note('memo', 'm2', '2026-11-01', 0, 'Memo'), note('x', 'm2', 'bad')],
    [{ id: 't', planetId: 'p2', createdAt: '2026-12-03T00:00:00Z' }], [{ date: '2026-12-04', items: 3, seconds: 60 }, { date: '2026-12-09', items: 0, seconds: 0 }]);
  assert.deepEqual(lapse.days, ['2026-12-01', '2026-12-03', '2026-12-04', '2026-12-05']);
});

test('planets and moons appear with their first note; counts grow; firsts make the ticker', () => {
  const lapse = buildTimelapse(planets, [note('b', 'm3', '2026-12-01'), note('a', 'm1', '2026-12-05'), note('c', 'm2', '2026-12-06')], [], []);
  const first = lapse.frameAt(0);
  assert.deepEqual(first.planets.map(p => p.id), ['p2']);
  assert.deepEqual(first.events.map(e => e.text), ['영어 행성에 첫 기록']);
  const end = lapse.frameAt(99);
  assert.deepEqual(end.planets.map(p => p.id), ['p1', 'p2']);
  assert.deepEqual(end.planets[0].moons.map(m => m.id), ['m1', 'm2']);
  assert.equal(end.notes, 3);
  assert.deepEqual(lapse.frameAt(2).events.map(e => e.text), ['신경망 위성에 착륙']);
  assert.equal(end.planets[0].moons[0].stage, 1);
});

test('empty history and labels', () => {
  const lapse = buildTimelapse(planets, [], [], []);
  assert.deepEqual(lapse.days, []);
  assert.equal(lapse.frameAt(0).planets.length, 0);
  assert.equal(dayLabel('2026-12-24'), '2026년 12월 24일');
});
