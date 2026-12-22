// Planet alignment: two subjects tied together in the concept map (a concept both use, or a
// relation between concepts of different subjects) line up now and then for one bridging question.
import type { ConceptGraph, ConceptKind } from './concepts.ts';

export interface AlignmentPair {
  key: string;
  planetA: string; planetB: string;
  conceptA: { name: string; description: string };
  conceptB: { name: string; description: string } | null;
  kind: ConceptKind | null;
}

/** Every tie between two subjects in the map, each once. */
export function alignmentPairs(graph: ConceptGraph | null): AlignmentPair[] {
  if (!graph) return [];
  const out = new Map<string, AlignmentPair>();
  const byId = new Map(graph.concepts.map(c => [c.id, c]));
  for (const c of graph.concepts) {
    const ids = [...new Set(c.planetIds)].sort();
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const key = `shared:${c.id}:${ids[i]}:${ids[j]}`;
      out.set(key, { key, planetA: ids[i], planetB: ids[j], conceptA: { name: c.name, description: c.description }, conceptB: null, kind: null });
    }
  }
  for (const l of graph.links) {
    const a = byId.get(l.source), b = byId.get(l.target);
    if (!a || !b || a.planetIds.length === 0 || b.planetIds.length === 0) continue;
    if (a.planetIds.some(id => b.planetIds.includes(id))) continue;
    const pa = [...a.planetIds].sort()[0], pb = [...b.planetIds].sort()[0];
    const key = `link:${l.source}:${l.target}:${l.kind}`;
    out.set(key, { key, planetA: pa, planetB: pb, conceptA: { name: a.name, description: a.description }, conceptB: { name: b.name, description: b.description }, kind: l.kind });
  }
  return [...out.values()];
}

export interface AlignmentMemory { lastDay: string; shown: Record<string, string> }
export const emptyMemory = (): AlignmentMemory => ({ lastDay: '', shown: {} });

/** Today's alignment, at most one a day: the tie shown longest ago (or never). */
export function todaysAlignment(pairs: AlignmentPair[], memory: AlignmentMemory, today: string): AlignmentPair | null {
  if (memory.lastDay === today || pairs.length === 0) return null;
  return [...pairs].sort((x, y) => (memory.shown[x.key] ?? '').localeCompare(memory.shown[y.key] ?? '') || x.key.localeCompare(y.key))[0];
}

export const remember = (memory: AlignmentMemory, pair: AlignmentPair, today: string): AlignmentMemory =>
  ({ lastDay: today, shown: { ...memory.shown, [pair.key]: today } });

export const alignmentMemoryKey = (profileId: string) => `pkps.alignment.${profileId}`;
