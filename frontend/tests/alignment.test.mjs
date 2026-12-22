import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignmentPairs, emptyMemory, remember, todaysAlignment } from '../src/utils/alignment.ts';

const c = (id, planetIds) => ({ id, name: id.toUpperCase(), aliases: [], description: `${id} 설명`, records: 1, terms: 0, mastery: 50, planetIds });
const graph = {
  concepts: [c('var', ['stat', 'ml']), c('of', ['ml']), c('bias', ['stat']), c('lr', ['ml'])],
  links: [{ source: 'bias', target: 'of', kind: 'related' }, { source: 'lr', target: 'of', kind: 'prerequisite' }],
};

test('shared concepts and cross-subject links, nothing inside one subject', () => {
  const pairs = alignmentPairs(graph);
  assert.equal(pairs.length, 2);
  const shared = pairs.find(p => p.key.startsWith('shared'));
  assert.deepEqual([shared.planetA, shared.planetB, shared.conceptA.name, shared.conceptB], ['ml', 'stat', 'VAR', null]);
  const link = pairs.find(p => p.key.startsWith('link'));
  assert.deepEqual([link.planetA, link.planetB, link.conceptB.name, link.kind], ['stat', 'ml', 'OF', 'related']);
  assert.deepEqual(alignmentPairs(null), []);
});

test('one a day, the longest unseen first', () => {
  const pairs = alignmentPairs(graph);
  const first = todaysAlignment(pairs, emptyMemory(), '2026-12-22');
  assert.ok(first);
  const mem = remember(emptyMemory(), first, '2026-12-22');
  assert.equal(todaysAlignment(pairs, mem, '2026-12-22'), null);
  const next = todaysAlignment(pairs, mem, '2026-12-23');
  assert.notEqual(next.key, first.key);
  assert.equal(todaysAlignment([], emptyMemory(), '2026-12-22'), null);
});
