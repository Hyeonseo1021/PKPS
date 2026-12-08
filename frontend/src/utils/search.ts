// Shapes returned by /api/search and helpers for showing them.

export interface RecordHit {
  id: string;
  title: string;
  sourceType: string;
  moonId: string;
  moonName: string;
  planetId: string;
  planetName: string;
  snippet: string;
  /** keyword: the words appear; meaning: close in meaning (embedding model). Absent for related records. */
  match?: 'keyword' | 'meaning';
  similarity?: number;
}

export interface TermHit {
  id: string;
  term: string;
  definition: string;
  example?: string;
  moonId?: string | null;
  sourceRecordId?: string | null;
  planetId: string;
  planetName: string;
}

export interface SearchResult {
  query: string;
  records: RecordHit[];
  terms: TermHit[];
  semantic: boolean;
}

export interface RelatedResult {
  mode: 'meaning' | 'keyword';
  items: RecordHit[];
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Splits text into plain and highlighted parts for the query words. Korean words often carry a
 * particle ("과적합이란"), so their first two characters are highlighted too.
 */
export function highlightParts(text: string, query: string): { text: string; hit: boolean }[] {
  const needles = new Set<string>();
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    needles.add(word);
    if (/[^\p{ASCII}]/u.test(word) && word.length > 2) needles.add(word.slice(0, 2));
  }
  if (needles.size === 0 || !text) return [{ text, hit: false }];
  const pattern = new RegExp(`(${[...needles].sort((a, b) => b.length - a.length).map(escapeRegExp).join('|')})`, 'gi');
  return text.split(pattern).filter(Boolean).map(part => ({ text: part, hit: needles.has(part.toLowerCase()) }));
}

/** Flat list of what Enter/arrow keys move through: records first, then terms. */
export const resultCount = (result: SearchResult | null) => (result ? result.records.length + result.terms.length : 0);
