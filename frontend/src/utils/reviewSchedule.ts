type ReviewRecord = {
  createdAt?: string;
  nextReviewDate?: string | null;
  reviewStage?: number;
  sourceType?: string | null;
};

export type ReviewDueType = 'scheduled' | 'legacy' | null;

const legacyIntervals = [10 * 60 * 1000, 24 * 60 * 60 * 1000, 7 * 24 * 60 * 60 * 1000, 30 * 24 * 60 * 60 * 1000];

export function getReviewDueType(record: ReviewRecord, now: number): ReviewDueType {
  // Memos are not reviewed until they are turned into a proper record.
  if (!record.createdAt || record.sourceType === 'Memo') return null;

  if (record.nextReviewDate) {
    // The API stores a calendar date, so compare it in the user's local day.
    const currentDate = new Date(now);
    const today = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`;
    return record.nextReviewDate.slice(0, 10) <= today ? 'scheduled' : null;
  }

  const stage = record.reviewStage ?? 0;
  const createdAt = Date.parse(record.createdAt);
  if (stage < 0 || stage >= legacyIntervals.length || !Number.isFinite(createdAt)) return null;
  return now - createdAt >= legacyIntervals[stage] ? 'legacy' : null;
}
