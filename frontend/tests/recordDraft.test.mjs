import assert from 'node:assert/strict';
import test from 'node:test';
import { EMPTY_DRAFT, draftChanged } from '../src/utils/recordDraft.ts';

const saved = { title: '과적합', summary: '훈련 데이터에만 맞음', tags: ['ML'], understandingLevel: 60, content: '<p>본문</p>' };

test('an untouched new entry has nothing to lose', () => {
  assert.equal(draftChanged({ ...EMPTY_DRAFT, content: '<p><br></p>' }, EMPTY_DRAFT), false);
  assert.equal(draftChanged({ ...EMPTY_DRAFT, title: '  ' }, EMPTY_DRAFT), false);
});

test('typing in a new entry counts as a change', () => {
  assert.equal(draftChanged({ ...EMPTY_DRAFT, content: '<p>메모</p>' }, EMPTY_DRAFT), true);
  assert.equal(draftChanged({ ...EMPTY_DRAFT, tags: ['ML'] }, EMPTY_DRAFT), true);
});

test('an edit is a change only when something differs from where it started', () => {
  assert.equal(draftChanged({ ...saved }, saved), false);
  assert.equal(draftChanged({ ...saved, content: '<p>본문 추가</p>' }, saved), true);
  assert.equal(draftChanged({ ...saved, understandingLevel: 70 }, saved), true);
  assert.equal(draftChanged({ ...saved, tags: ['DL'] }, saved), true);
});
