// Quick notes are stored as records with sourceType "Memo". They are notes-to-self:
// kept in the notebook, but left out of reviews, quizzes and checks until promoted.
export const MEMO_SOURCE = 'Memo';
export const NOTE_SOURCE = 'Blank';

export const isMemo = (record: { sourceType?: string | null }) => record.sourceType === MEMO_SOURCE;

/** Title for a quick memo: its first line, shortened. */
export const memoTitle = (text: string) => {
  const firstLine = text.trim().split('\n')[0].trim();
  return firstLine.length > 40 ? `${firstLine.slice(0, 40)}…` : firstLine || '메모';
};
