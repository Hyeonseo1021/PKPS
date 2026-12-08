import assert from 'node:assert/strict';
import test from 'node:test';
import { highlightParts, resultCount } from '../src/utils/search.ts';

test('query words are highlighted case-insensitively', () => {
  assert.deepEqual(highlightParts('Dropout은 dropout과 같다', 'DROPOUT'), [
    { text: 'Dropout', hit: true }, { text: '은 ', hit: false }, { text: 'dropout', hit: true }, { text: '과 같다', hit: false },
  ]);
});

test('Korean words with particles still highlight their stem', () => {
  const parts = highlightParts('모델의 과적합 현상', '과적합이란');
  assert.ok(parts.some(p => p.hit && p.text === '과적'));
});

test('regex characters in the query are treated literally', () => {
  assert.deepEqual(highlightParts('L2 (정규화)', '(정'), [
    { text: 'L2 ', hit: false }, { text: '(정', hit: true }, { text: '규화)', hit: false },
  ]);
});

test('empty query leaves text alone and counts results', () => {
  assert.deepEqual(highlightParts('abc', '  '), [{ text: 'abc', hit: false }]);
  assert.equal(resultCount(null), 0);
  assert.equal(resultCount({ query: 'x', records: [{}, {}], terms: [{}], semantic: false }), 3);
});
