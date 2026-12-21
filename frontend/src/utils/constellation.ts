/** Where each concept sits on the constellation (concept map) screen: a small force layout.
 *  Concepts of one subject gather around that subject's spot on a ring; linked concepts pull
 *  together; all of them push apart. Seeded, so the sky looks the same every time it opens. */
import type { ConceptGraph } from './concepts.ts';

export interface Placed { id: string; x: number; y: number }
export interface Anchor { planetId: string; x: number; y: number }

const hash = (text: string) => { let h = 2166136261; for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

export function constellationLayout(graph: ConceptGraph, planetIds: string[], iterations = 260): { stars: Placed[]; anchors: Anchor[] } {
  const ring = planetIds.length > 1 ? 0.62 : 0;
  const anchors: Anchor[] = planetIds.map((planetId, i) => {
    const a = (i / Math.max(1, planetIds.length)) * Math.PI * 2 - Math.PI / 2;
    return { planetId, x: Math.cos(a) * ring, y: Math.sin(a) * ring };
  });
  const home = new Map(anchors.map(a => [a.planetId, a]));
  const nodes = graph.concepts.map(c => {
    const anchor = home.get(c.planetIds[0]) ?? { x: 0, y: 0 };
    const angle = hash(c.id) * Math.PI * 2, r = 0.05 + hash(`${c.id}r`) * 0.25;
    return { id: c.id, x: anchor.x + Math.cos(angle) * r, y: anchor.y + Math.sin(angle) * r, ax: anchor.x, ay: anchor.y, vx: 0, vy: 0 };
  });
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const edges = graph.links.map(l => [index.get(l.source), index.get(l.target)]).filter((e): e is [number, number] => e[0] !== undefined && e[1] !== undefined);
  const n = nodes.length;
  const spacing = Math.min(0.32, 1.1 / Math.sqrt(Math.max(n, 1)));
  for (let it = 0; it < iterations; it++) {
    const cool = 1 - it / iterations;
    for (let i = 0; i < n; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < n; j++) {
        const b = nodes[j];
        let dx = a.x - b.x, dy = a.y - b.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1e-6) { dx = hash(`${a.id}${b.id}`) - 0.5; dy = 0.3; d2 = dx * dx + dy * dy; }
        const f = (spacing * spacing) / d2 * 0.012;
        a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
      }
      a.vx += (a.ax - a.x) * 0.012;
      a.vy += (a.ay - a.y) * 0.012;
    }
    for (const [i, j] of edges) {
      const a = nodes[i], b = nodes[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1e-3;
      const f = (d - spacing) * 0.04;
      a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f;
    }
    for (const a of nodes) {
      const v = Math.hypot(a.vx, a.vy), max = 0.05 * cool + 0.002;
      if (v > max) { a.vx *= max / v; a.vy *= max / v; }
      a.x += a.vx; a.y += a.vy;
      a.vx *= 0.6; a.vy *= 0.6;
    }
  }
  // Fit into -1..1, keeping the shape.
  const extent = Math.max(0.2, ...nodes.map(a => Math.max(Math.abs(a.x), Math.abs(a.y))));
  const k = 0.92 / extent;
  return {
    stars: nodes.map(a => ({ id: a.id, x: a.x * k, y: a.y * k })),
    anchors: anchors.map(a => ({ ...a, x: a.x * k, y: a.y * k })),
  };
}
