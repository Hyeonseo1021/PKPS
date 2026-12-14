/** What the notebook editor holds; compared with how it looked when writing started. */
export type DraftFields = {
  title: string;
  summary: string;
  tags: string[];
  understandingLevel: number;
  content: string;
};

export const EMPTY_DRAFT: DraftFields = { title: '', summary: '', tags: [], understandingLevel: 50, content: '' };

/** Editor HTML with nothing visible in it (empty paragraphs, line breaks, spaces) counts as empty. */
const normalizeContent = (html: string) => {
  const trimmed = html.trim();
  return /^(?:<(?:p|div|br)\s*\/?>|<\/(?:p|div)>|&nbsp;|\s)*$/i.test(trimmed) ? '' : trimmed;
};

/** True when the draft differs from where writing started, so leaving it would lose something. */
export const draftChanged = (draft: DraftFields, start: DraftFields) =>
  draft.title.trim() !== start.title.trim()
  || draft.summary.trim() !== start.summary.trim()
  || draft.understandingLevel !== start.understandingLevel
  || draft.tags.length !== start.tags.length
  || draft.tags.some((tag, index) => tag !== start.tags[index])
  || normalizeContent(draft.content) !== normalizeContent(start.content);
