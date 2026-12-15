import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeCandidates } from '../src/utils/termCandidates.ts';

test('terms from several notes merge without duplicates or glossary repeats', () => {
  const merged = mergeCandidates([
    { recordId: 'r1', drafts: [{ term: 'Dropout', definition: 'a' }, { term: '과적합', definition: 'b' }] },
    { recordId: 'r2', drafts: [{ term: 'dropout ', definition: 'c' }, { term: '교차 검증', definition: 'd' }, { term: ' ', definition: 'e' }] },
  ], ['과적합']);
  assert.deepEqual(merged.map(t => [t.term, t.sourceRecordId]), [['Dropout', 'r1'], ['교차 검증', 'r2']]);
});
