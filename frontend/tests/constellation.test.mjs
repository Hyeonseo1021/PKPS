import assert from 'node:assert/strict';
import test from 'node:test';
import { constellationLayout } from '../src/utils/constellation.ts';

const node = (id, planet) => ({ id, name: id, aliases: [], description: '', records: 1, terms: 0, mastery: 50, planetIds: planet ? [planet] : [] });
const graph = {
  concepts: [node('a', 'p1'), node('b', 'p1'), node('c', 'p1'), node('x', 'p2'), node('y', 'p2'), node('lonely', null)],
  links: [{ source: 'a', target: 'b', kind: 'related' }, { source: 'c', target: 'x', kind: 'prerequisite' }],
};
const dist = (s, i, j) => Math.hypot(s[i].x - s[j].x, s[i].y - s[j].y);

test('same sky every time, inside the frame, nobody on top of anybody', () => {
  const one = constellationLayout(graph, ['p1', 'p2']);
  assert.deepEqual(one, constellationLayout(graph, ['p1', 'p2']));
  for (const s of one.stars) assert.ok(Math.abs(s.x) <= 1 && Math.abs(s.y) <= 1);
  for (let i = 0; i < one.stars.length; i++) for (let j = i + 1; j < one.stars.length; j++) assert.ok(dist(one.stars, i, j) > 0.05);
});

test('a subject keeps its concepts together, apart from the other subject', () => {
  const { stars, anchors } = constellationLayout(graph, ['p1', 'p2']);
  const at = id => stars.find(s => s.id === id);
  const near = (s, a) => Math.hypot(s.x - a.x, s.y - a.y);
  assert.ok(near(at('a'), anchors[0]) < near(at('a'), anchors[1]));
  assert.ok(near(at('y'), anchors[1]) < near(at('y'), anchors[0]));
});

test('an empty map is fine', () => {
  assert.deepEqual(constellationLayout({ concepts: [], links: [] }, []), { stars: [], anchors: [] });
});
