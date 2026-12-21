import assert from 'node:assert/strict';
import test from 'node:test';
import { byKind, flightLog, kindLabel } from '../src/utils/exploration.ts';

test('radio lines arrive as the trip goes on', () => {
  const moons = { kind: 'moons', planetId: 'p' };
  assert.deepEqual(flightLog(moons, { planet: '머신러닝', moonCount: 2 }, 0), ['탐사선 발사 · 머신러닝 궤도를 벗어나는 중']);
  const later = flightLog(moons, { planet: '머신러닝', moonCount: 2 }, 4000);
  assert.equal(later.length, 3);
  assert.match(later[2], /위성 2개/);
  const supplies = { kind: 'supplies', planetId: 'p', moonId: 'm', kinds: ['paper', 'github'] };
  assert.match(flightLog(supplies, { planet: 'ML', moon: '앙상블', moonCount: 1 }, 4000).at(-1), /논문 · GitHub 예제/);
});

test('supplies are grouped in the fixed order of kinds', () => {
  const items = [{ kind: 'github', t: 1 }, { kind: 'paper', t: 2 }, { kind: 'github', t: 3 }];
  assert.deepEqual(byKind(items).map(g => [g.kind, g.items.map(i => i.t)]), [['paper', [2]], ['github', [1, 3]]]);
  assert.equal(kindLabel('video'), '강의 영상');
});

test('weak-spot trips have their own radio lines', () => {
  const weak = { kind: 'weak', planetId: 'p', spots: [{ kind: 'record', id: 'r', reasons: [] }, { kind: 'term', id: 't', reasons: [] }] };
  const lines = flightLog(weak, { planet: '머신러닝', moonCount: 1 }, 5000);
  assert.match(lines[0], /약한 지점 2곳/);
  assert.equal(lines.length, 3);
});
