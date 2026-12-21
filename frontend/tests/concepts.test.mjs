import assert from 'node:assert/strict';
import test from 'node:test';
import { relationGroups, weakRoots } from '../src/utils/concepts.ts';

test('relations read from the concept: what comes first, what builds on it, mix-ups', () => {
  const groups = relationGroups([
    { id: 'gd', name: '경사하강법', kind: 'prerequisite', outgoing: false },
    { id: 'bp', name: '역전파', kind: 'prerequisite', outgoing: true },
    { id: 'u', name: '과소적합', kind: 'contrasts', outgoing: true },
    { id: 'r', name: '정규화', kind: 'is_a', outgoing: false },
  ]);
  assert.deepEqual(groups.map(g => [g.title, g.items.map(i => i.name)]), [
    ['먼저 알아야 할 것', ['경사하강법']],
    ['이걸 바탕으로 배우는 것', ['역전파']],
    ['세부 종류', ['정규화']],
    ['헷갈리기 쉬운 것', ['과소적합']],
  ]);
});

test('weak roots walk prerequisites back and keep only weak ones', () => {
  const node = (id, mastery) => ({ id, name: id, aliases: [], description: '', records: 1, terms: 0, mastery, planetIds: [] });
  const graph = {
    concepts: [node('calc', 30), node('gd', 80), node('bp', 20), node('lin', null), node('chain', 50)],
    links: [
      { source: 'calc', target: 'gd', kind: 'prerequisite' },
      { source: 'gd', target: 'bp', kind: 'prerequisite' },
      { source: 'chain', target: 'bp', kind: 'prerequisite' },
      { source: 'lin', target: 'bp', kind: 'prerequisite' },
      { source: 'bp', target: 'calc', kind: 'related' },
    ],
  };
  assert.deepEqual(weakRoots(graph, ['bp']).map(n => n.id), ['chain', 'calc']);
  assert.deepEqual(weakRoots(graph, ['bp'], 60, 1).map(n => n.id), ['chain']);
});
