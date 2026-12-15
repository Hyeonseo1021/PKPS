import type { TermDraft } from '../store/appStore.ts';

const key = (term: string) => term.trim().toLowerCase().replace(/\s+/g, ' ');

/** Candidates from several notes as one list: the first of each term wins, and terms the
 *  glossary already has are left out. Each keeps the note it came from. */
export function mergeCandidates(found: { recordId: string; drafts: TermDraft[] }[], existing: string[]): (TermDraft & { sourceRecordId: string })[] {
  const seen = new Set(existing.map(key));
  const merged: (TermDraft & { sourceRecordId: string })[] = [];
  for (const { recordId, drafts } of found) {
    for (const draft of drafts) {
      const k = key(draft.term);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      merged.push({ ...draft, sourceRecordId: recordId });
    }
  }
  return merged;
}
