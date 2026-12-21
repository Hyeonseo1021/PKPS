/** The concept map: shapes from /api/concepts and how a concept's relations read from its side. */
export type ConceptKind = 'prerequisite' | 'is_a' | 'part_of' | 'contrasts' | 'related';
export const CONCEPT_KINDS: { kind: ConceptKind; label: string }[] = [
  { kind: 'prerequisite', label: '먼저 알아야 함' },
  { kind: 'is_a', label: '~의 한 종류' },
  { kind: 'part_of', label: '~의 일부' },
  { kind: 'contrasts', label: '헷갈리기 쉬움' },
  { kind: 'related', label: '관련' },
];
export const kindText = (kind: string) => CONCEPT_KINDS.find(k => k.kind === kind)?.label ?? kind;

export interface ConceptNode { id: string; name: string; aliases: string[]; description: string; records: number; terms: number; mastery: number | null; planetIds: string[] }
export interface ConceptLink { source: string; target: string; kind: ConceptKind }
export interface ConceptGraph { concepts: ConceptNode[]; links: ConceptLink[]; about?: { kind: 'record' | 'term'; id: string; concept: string }[] }

export interface ConceptNeighbour { id: string; name: string; kind: ConceptKind; outgoing: boolean }
export interface ConceptDetail {
  id: string; name: string; aliases?: string[]; description?: string;
  records: { id: string; title: string; understanding: number; moonId: string; moon: string; planetId: string; planet: string }[];
  terms: { id: string; term: string; definition: string; planet: string }[];
  links: ConceptNeighbour[];
}
export interface ProposedConcept { name: string; aliases: string[]; description: string; existing: boolean }
export interface ProposedRelation { from: string; to: string; kind: ConceptKind }

/** A concept's relations grouped as they read from it ("what must come first", "what builds on it"...). */
export function relationGroups(links: ConceptNeighbour[]): { title: string; items: ConceptNeighbour[] }[] {
  const pick = (kind: ConceptKind, outgoing?: boolean) => links.filter(l => l.kind === kind && (outgoing === undefined || l.outgoing === outgoing));
  return [
    { title: '먼저 알아야 할 것', items: pick('prerequisite', false) },
    { title: '이걸 바탕으로 배우는 것', items: pick('prerequisite', true) },
    { title: '더 넓은 개념 (~의 한 종류)', items: pick('is_a', true) },
    { title: '세부 종류', items: pick('is_a', false) },
    { title: '속한 곳 (~의 일부)', items: pick('part_of', true) },
    { title: '구성 요소', items: pick('part_of', false) },
    { title: '헷갈리기 쉬운 것', items: pick('contrasts') },
    { title: '관련', items: pick('related') },
  ].filter(g => g.items.length > 0);
}

/** For weak spots: concepts that must come first and are themselves weak (understanding under `below`),
 *  found by walking prerequisite links back from the given concepts, nearest first. */
export function weakRoots(graph: ConceptGraph, from: string[], below = 60, depth = 3): ConceptNode[] {
  const byId = new Map(graph.concepts.map(c => [c.id, c]));
  const before = new Map<string, string[]>();
  for (const l of graph.links) if (l.kind === 'prerequisite') before.set(l.target, [...(before.get(l.target) ?? []), l.source]);
  const seen = new Set(from);
  const found: ConceptNode[] = [];
  let frontier = from;
  for (let d = 0; d < depth && frontier.length; d++) {
    const next: string[] = [];
    for (const id of frontier) for (const p of before.get(id) ?? []) {
      if (seen.has(p)) continue;
      seen.add(p);
      next.push(p);
      const node = byId.get(p);
      if (node && node.mastery !== null && node.mastery < below) found.push(node);
    }
    frontier = next;
  }
  return found;
}

/** The weak roots of one note or card, by what the map says it is about. */
export function weakRootsOf(graph: ConceptGraph | null, kind: 'record' | 'term', id: string): ConceptNode[] {
  if (!graph?.about) return [];
  const mine = graph.about.filter(a => a.kind === kind && a.id === id).map(a => a.concept);
  return mine.length ? weakRoots(graph, mine).filter(n => !mine.includes(n.id)) : [];
}
