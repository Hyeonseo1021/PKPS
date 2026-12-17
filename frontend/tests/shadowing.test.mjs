import assert from 'node:assert/strict';
import test from 'node:test';
import { SHADOW_PASS, compareShadow, shadowSentences } from '../src/utils/shadowing.ts';

const note = (id, content, extra = {}) => ({ id, moonId: 'm', title: id, summary: '', content, tags: [], understandingLevel: 50, createdAt: '', updatedAt: '', ...extra });
const term = (id, example) => ({ id, planetId: 'p', term: id, definition: '', example, createdAt: '', updatedAt: '' });

test('sentences come from term examples, then notes, in the study language only', () => {
  const picked = shadowSentences(
    [note('r1', '<p>Overfitting means the model memorises the training data. 과적합은 외우는 것.</p><p>Short one.</p><p>Overfitting means the model memorises the training data.</p>'),
     note('m', '<p>This memo sentence is long enough to count.</p>', { sourceType: 'Memo' })],
    [term('t1', 'Dropout switches off random neurons while training.'), term('t2', null)],
  );
  assert.deepEqual(picked.map(s => [s.text, s.termId ?? s.recordId]), [
    ['Dropout switches off random neurons while training.', 't1'],
    ['Overfitting means the model memorises the training data.', 'r1'],
  ]);
});

test('heard words are lined up with the sentence', () => {
  const result = compareShadow('The model memorises the training data.', 'the model memorizes the training data');
  assert.deepEqual(result.words.map(w => w.said), [true, true, false, true, true, true]);
  assert.deepEqual(result.extra, ['memorizes']);
  assert.equal(result.score, 83);
  assert.ok(result.score >= SHADOW_PASS);
});

test('punctuation, case and apostrophes do not count against you', () => {
  const result = compareShadow("It's fine, isn't it?", "it’s fine isn't it");
  assert.equal(result.score, 100);
  assert.deepEqual(result.extra, []);
});

test('saying nothing or something else scores low', () => {
  assert.equal(compareShadow('Cross validation helps.', '').score, 0);
  assert.equal(compareShadow('Cross validation helps.', 'banana phone').score, 0);
});
