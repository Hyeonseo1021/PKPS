import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCloze, isClozeCorrect, boldPhrases } from '../src/utils/cloze.ts';
import { interleave, isTermDue, recordsInScope, scoreFromResults, termsInScope } from '../src/utils/practice.ts';

const now = new Date(2026, 11, 3, 12).getTime();
const html = '<p>과적합은 모델이 데이터를 외워 버리는 현상이다.</p><p>정규화는 <b>훈련 데이터</b>에 과적합하지 않게 돕는다. 짧다.</p>';

test('cloze blanks glossary words and bold text, one sentence each', () => {
  const items = buildCloze('r1', html, ['과적합', ...boldPhrases(html)]);
  assert.equal(items.length, 2);
  assert.equal(items[0].answer, '과적합');
  assert.deepEqual(items[0].parts, [{ blank: true }, '은 모델이 데이터를 외워 버리는 현상이다.']);
  assert.equal(items[1].answer, '훈련 데이터');
});

test('cloze skips keywords that are not in the text', () => {
  assert.deepEqual(buildCloze('r1', html, ['딥러닝']), []);
});

test('cloze answers ignore case, spacing and punctuation', () => {
  assert.equal(isClozeCorrect(' 훈련데이터 ', '훈련 데이터'), true);
  assert.equal(isClozeCorrect('Overfitting.', 'overfitting'), true);
  assert.equal(isClozeCorrect('', '과적합'), false);
  assert.equal(isClozeCorrect('정규화', '과적합'), false);
});

const planets = [{ id: 'p1', moons: [{ id: 'm1' }, { id: 'm2' }] }, { id: 'p2', moons: [{ id: 'm3' }] }];
const old = new Date(now - 30 * 86_400_000).toISOString();
const records = [
  { id: 'a', moonId: 'm1', understandingLevel: 80, createdAt: old, nextReviewDate: '2026-12-10' },
  { id: 'b', moonId: 'm1', understandingLevel: 20, createdAt: old, nextReviewDate: '2026-12-10' },
  { id: 'c', moonId: 'm2', understandingLevel: 90, createdAt: old, nextReviewDate: '2026-12-01' },
  { id: 'memo', moonId: 'm1', understandingLevel: 50, createdAt: old, sourceType: 'Memo' },
  { id: 'd', moonId: 'm3', understandingLevel: 50, createdAt: old, nextReviewDate: '2026-12-02' },
];

test('practice records: memos never, today only due, otherwise due then weakest', () => {
  assert.deepEqual(recordsInScope({ kind: 'today' }, records, planets, now).map(r => r.id), ['c', 'd']);
  assert.deepEqual(recordsInScope({ kind: 'planet', planetId: 'p1' }, records, planets, now).map(r => r.id), ['c', 'b', 'a']);
  assert.deepEqual(recordsInScope({ kind: 'moon', moonId: 'm1' }, records, planets, now).map(r => r.id), ['b', 'a']);
  assert.deepEqual(recordsInScope({ kind: 'record', recordId: 'memo' }, records, planets, now), []);
});

test('terms: new and due cards count as due; scopes filter by planet, moon or source record', () => {
  const terms = [
    { id: 't1', planetId: 'p1', moonId: 'm1', nextReviewDate: null },
    { id: 't2', planetId: 'p1', sourceRecordId: 'c', nextReviewDate: '2026-12-20' },
    { id: 't3', planetId: 'p2', nextReviewDate: '2026-12-03' },
  ];
  assert.equal(isTermDue(terms[1], now), false);
  assert.deepEqual(termsInScope({ kind: 'today' }, terms, records, now).map(t => t.id), ['t1', 't3']);
  assert.deepEqual(termsInScope({ kind: 'moon', moonId: 'm2' }, terms, records, now).map(t => t.id), ['t2']);
  assert.deepEqual(termsInScope({ kind: 'planet', planetId: 'p1' }, terms, records, now).map(t => t.id), ['t1', 't2']);
});

test('scores and interleaving', () => {
  assert.equal(scoreFromResults(0, 3), 1);
  assert.equal(scoreFromResults(3, 3), 5);
  assert.equal(scoreFromResults(0, 0), null);
  assert.deepEqual(interleave([1, 2, 3], ['a'], [true, false]), [1, 'a', true, 2, false, 3]);
});
