import assert from 'node:assert/strict';
import test from 'node:test';
import { getReviewDueType } from '../src/utils/reviewSchedule.ts';

const now = new Date(2026, 10, 4, 9).getTime();
const oldRecord = { createdAt: new Date(now - 60 * 24 * 60 * 60 * 1000).toISOString(), reviewStage: 1 };

test('a future scheduled date takes precedence over legacy age', () => {
  assert.equal(getReviewDueType({ ...oldRecord, nextReviewDate: '2026-11-05' }, now), null);
});

test('a scheduled review is due on its local calendar day', () => {
  assert.equal(getReviewDueType({ ...oldRecord, nextReviewDate: '2026-11-04' }, now), 'scheduled');
  assert.equal(getReviewDueType({ ...oldRecord, nextReviewDate: '2026-11-03' }, now), 'scheduled');
});

test('records without a scheduled date use the legacy interval', () => {
  const createdAt = new Date(now - 11 * 60 * 1000).toISOString();
  assert.equal(getReviewDueType({ createdAt, reviewStage: 0 }, now), 'legacy');
  assert.equal(getReviewDueType({ createdAt, reviewStage: 0 }, now - 2 * 60 * 1000), null);
  assert.equal(getReviewDueType({ ...oldRecord, reviewStage: 4 }, now), null);
});

test('memos are never due for review', () => {
  assert.equal(getReviewDueType({ ...oldRecord, sourceType: 'Memo' }, now), null);
  assert.equal(getReviewDueType({ ...oldRecord, sourceType: 'Memo', nextReviewDate: '2026-11-01' }, now), null);
});
