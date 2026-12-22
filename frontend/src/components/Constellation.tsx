import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getDifficultyColor, useAppStore } from '../store/appStore';
import { constellationLayout } from '../utils/constellation';
import { kindText, type ConceptNode } from '../utils/concepts';
import { ConceptExtractModal } from './ConceptExtractModal';
import { alignmentPairs } from '../utils/alignment';

const LINK_COLOR: Record<string, string> = {
  prerequisite: 'rgba(159,232,255,0.55)', is_a: 'rgba(200,210,255,0.4)', part_of: 'rgba(200,210,255,0.4)',
  contrasts: 'rgba(255,140,120,0.55)', related: 'rgba(255,255,255,0.22)',
};

/** The constellation: every concept a star (brighter = better understood, bigger = more notes),
 *  every relation a line. Lines between subjects shine gold. Drag to move, wheel to zoom,
 *  click a star to open the concept. */
export const Constellation = () => {
  const open = useAppStore(s => s.constellationOpen);
  const setOpen = useAppStore(s => s.setConstellationOpen);
  const graph = useAppStore(s => s.conceptGraph);
  const fetchConceptGraph = useAppStore(s => s.fetchConceptGraph);
  const planets = useAppStore(s => s.planets);
  const records = useAppStore(s => s.knowledgeRecords);
  const openAlignment = useAppStore(s => s.openAlignment);
  const [walk, setWalk] = useState<{ ids: string[]; index: number } | null>(null);
  const openConcept = useAppStore(s => s.openConcept);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef({ x: 0, y: 0, zoom: 1, drag: null as null | { x: number; y: number; moved: boolean } });
  const [hover, setHover] = useState<ConceptNode | null>(null);
  const hoverRef = useRef<string | null>(null);

  useEffect(() => { if (open) void fetchConceptGraph(); }, [open, fetchConceptGraph]);

  const planetIds = useMemo(() => planets.map(p => p.id), [planets]);
  const layout = useMemo(() => (graph ? constellationLayout(graph, planetIds) : null), [graph, planetIds]);
  const colorOf = useMemo(() => new Map(planets.map(p => [p.id, getDifficultyColor(p.difficulty)])), [planets]);

  useEffect(() => {
    if (!open || !graph || !layout) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const byId = new Map(graph.concepts.map(c => [c.id, c]));
    const pos = new Map(layout.stars.map(s => [s.id, s]));
    let frame = 0;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const dpr = window.devicePixelRatio || 1;
      const W = canvas.clientWidth, H = canvas.clientHeight;
      if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#04050a';
      ctx.fillRect(0, 0, W, H);
      const v = view.current;
      const scale = Math.min(W, H) * 0.44 * v.zoom;
      const sx = (x: number) => W / 2 + (x + v.x) * scale;
      const sy = (y: number) => H / 2 + (y + v.y) * scale;
      const t = now / 1000;
      const focus = hoverRef.current;
      const near = new Set(focus ? graph.links.filter(l => l.source === focus || l.target === focus).flatMap(l => [l.source, l.target]) : []);

      // Faint background stars.
      for (let i = 0; i < 160; i++) {
        ctx.globalAlpha = 0.15 + 0.15 * Math.sin(t + i);
        ctx.fillStyle = '#fff';
        ctx.fillRect((i * 97.3) % W, (i * 57.7) % H, 1.2, 1.2);
      }
      ctx.globalAlpha = 1;

      // Subject names where their concepts gather.
      ctx.font = '600 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      for (const a of layout.anchors) {
        const planet = planets.find(p => p.id === a.planetId);
        if (!planet || !graph.concepts.some(c => c.planetIds[0] === a.planetId)) continue;
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.fillText(planet.name, sx(a.x), sy(a.y) - 0.42 * scale * 0.5);
      }

      // Lines.
      for (const l of graph.links) {
        const a = pos.get(l.source), b = pos.get(l.target);
        if (!a || !b) continue;
        const ca = byId.get(l.source), cb = byId.get(l.target);
        const across = ca && cb && ca.planetIds.length && cb.planetIds.length && !ca.planetIds.some(p => cb.planetIds.includes(p));
        const lit = !focus || l.source === focus || l.target === focus;
        ctx.globalAlpha = lit ? 1 : 0.15;
        ctx.strokeStyle = across ? 'rgba(255,214,120,0.8)' : LINK_COLOR[l.kind] ?? 'rgba(255,255,255,0.2)';
        ctx.lineWidth = across ? 1.8 : 1.2;
        if (across) { ctx.shadowColor = '#ffd678'; ctx.shadowBlur = 8; }
        ctx.setLineDash(l.kind === 'contrasts' ? [5, 5] : []);
        const x1 = sx(a.x), y1 = sy(a.y), x2 = sx(b.x), y2 = sy(b.y);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.setLineDash([]);
        if (l.kind === 'prerequisite') {
          // Arrow toward what is learnt after.
          const ang = Math.atan2(y2 - y1, x2 - x1), mx = x1 + (x2 - x1) * 0.6, my = y1 + (y2 - y1) * 0.6;
          ctx.fillStyle = ctx.strokeStyle;
          ctx.beginPath();
          ctx.moveTo(mx + Math.cos(ang) * 7, my + Math.sin(ang) * 7);
          ctx.lineTo(mx + Math.cos(ang + 2.5) * 6, my + Math.sin(ang + 2.5) * 6);
          ctx.lineTo(mx + Math.cos(ang - 2.5) * 6, my + Math.sin(ang - 2.5) * 6);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      // Stars.
      for (const c of graph.concepts) {
        const p = pos.get(c.id);
        if (!p) continue;
        const x = sx(p.x), y = sy(p.y);
        const r = 4.5 + 2.6 * Math.sqrt(c.records + c.terms);
        const bright = c.mastery === null ? 0.35 : 0.35 + 0.65 * (c.mastery / 100);
        const color = colorOf.get(c.planetIds[0]) ?? '#cfd6e6';
        const dim = focus && focus !== c.id && !near.has(c.id);
        ctx.globalAlpha = dim ? 0.25 : 1;
        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
        glow.addColorStop(0, color);
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = (dim ? 0.1 : 0.45) * bright;
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(x, y, r * 4, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = dim ? 0.3 : bright;
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(x, y, r * (0.9 + 0.08 * Math.sin(t * 2 + p.x * 9)), 0, Math.PI * 2); ctx.fill();
        if (c.mastery !== null && c.mastery < 60) {
          ctx.strokeStyle = 'rgba(255,120,110,0.8)'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(x, y, r + 4, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.globalAlpha = dim ? 0.3 : 0.9;
        ctx.fillStyle = '#e8ecf4';
        ctx.font = `${focus === c.id ? 700 : 500} 14px system-ui, sans-serif`;
        ctx.fillText(c.name, x, y + r + 16);
      }
      ctx.globalAlpha = 1;
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [open, graph, layout, planets, colorOf]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !useAppStore.getState().openConceptId) setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  const starAt = (clientX: number, clientY: number): ConceptNode | null => {
    const canvas = canvasRef.current;
    if (!canvas || !graph || !layout) return null;
    const rect = canvas.getBoundingClientRect();
    const v = view.current, W = rect.width, H = rect.height, scale = Math.min(W, H) * 0.44 * v.zoom;
    let best: ConceptNode | null = null, bestD = 18;
    for (const s of layout.stars) {
      const d = Math.hypot(W / 2 + (s.x + v.x) * scale - (clientX - rect.left), H / 2 + (s.y + v.y) * scale - (clientY - rect.top));
      if (d < bestD) { bestD = d; best = graph.concepts.find(c => c.id === s.id) ?? null; }
    }
    return best;
  };
  const empty = !graph || graph.concepts.length === 0;
  // Notes not on the map yet, newest first: they can be gone through one after another.
  const mapped = new Set((graph?.about ?? []).filter(a => a.kind === 'record').map(a => a.id));
  const unmapped = records.filter(r => r.sourceType !== 'Memo' && !mapped.has(r.id))
    .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  const walkRecord = walk ? records.find(r => r.id === walk.ids[walk.index]) : undefined;

  // On the page itself, above the HUD and every other layer.
  return createPortal(
    <div className="fixed inset-0 z-[880] bg-black pointer-events-auto">
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
        onMouseDown={e => { view.current.drag = { x: e.clientX, y: e.clientY, moved: false }; }}
        onMouseMove={e => {
          const v = view.current;
          if (v.drag) {
            const scale = Math.min(e.currentTarget.clientWidth, e.currentTarget.clientHeight) * 0.44 * v.zoom;
            const dx = e.clientX - v.drag.x, dy = e.clientY - v.drag.y;
            if (Math.abs(dx) + Math.abs(dy) > 3) v.drag.moved = true;
            v.x += dx / scale; v.y += dy / scale; v.drag.x = e.clientX; v.drag.y = e.clientY;
            return;
          }
          const star = starAt(e.clientX, e.clientY);
          hoverRef.current = star?.id ?? null;
          setHover(star);
        }}
        onMouseUp={e => {
          const drag = view.current.drag;
          view.current.drag = null;
          if (drag && !drag.moved) { const star = starAt(e.clientX, e.clientY); if (star) openConcept(star.id); }
        }}
        onMouseLeave={() => { view.current.drag = null; hoverRef.current = null; setHover(null); }}
        onWheel={e => { const v = view.current; v.zoom = Math.min(4, Math.max(0.4, v.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12))); }}
      />
      <div className="pointer-events-none absolute left-8 top-14">
        <h2 className="text-2xl text-white">지식 별자리</h2>
        <p className="mt-1 text-sm text-white/60">별 하나가 개념 하나예요. 밝을수록 잘 알고, 클수록 기록이 많아요. 붉은 테는 아직 약한 개념이에요.</p>
        {unmapped.length > 0 && (
          <button
            onClick={() => setWalk({ ids: unmapped.map(r => r.id), index: 0 })}
            className="pointer-events-auto mt-3 rounded-lg border border-hologram-cyan/40 bg-hologram-cyan/[0.07] px-4 py-2 text-sm text-white hover:border-hologram-cyan/70"
          >
            개념이 없는 기록 {unmapped.length}개에서 별 찾기
          </button>
        )}
        {(() => {
          const ties = alignmentPairs(graph ?? null).filter(p => planets.some(x => x.id === p.planetA) && planets.some(x => x.id === p.planetB));
          return ties.length > 0 ? (
            <button
              onClick={() => openAlignment(ties[Math.floor(Math.random() * ties.length)])}
              className="pointer-events-auto ml-2 mt-3 rounded-lg border border-[#ffd678]/40 bg-[#ffd678]/[0.07] px-4 py-2 text-sm text-white hover:border-[#ffd678]/70"
            >
              행성 직렬 관측 ({ties.length})
            </button>
          ) : null;
        })()}
      </div>
      <div className="pointer-events-none absolute bottom-8 left-8 flex flex-col gap-1.5 text-xs text-white/65">
        <span><span className="mr-2 inline-block h-0.5 w-6 bg-[#9fe8ff] align-middle" />먼저 알아야 함 (화살표 방향으로 배워요)</span>
        <span><span className="mr-2 inline-block w-6 border-t border-dashed border-[#ff8c78] align-middle" />헷갈리기 쉬움</span>
        <span><span className="mr-2 inline-block h-0.5 w-6 bg-[#ffd678] align-middle" />과목을 넘는 연결</span>
        <span>드래그로 움직이고, 휠로 확대해요. 별을 누르면 개념이 열려요.</span>
      </div>
      {hover && (
        <div className="pointer-events-none absolute right-8 top-14 w-72 rounded-xl border border-white/10 bg-panel/95 p-4 text-sm">
          <p className="text-lg text-white">{hover.name}</p>
          {hover.description && <p className="mt-1 text-white/70">{hover.description}</p>}
          <p className="mt-2 text-white/60">{hover.mastery !== null ? `이해도 ${hover.mastery}% · ` : ''}기록 {hover.records} · 용어 {hover.terms}</p>
          <ul className="mt-2 text-xs text-white/55">
            {graph!.links.filter(l => l.source === hover.id || l.target === hover.id).slice(0, 6).map((l, i) => {
              const other = graph!.concepts.find(c => c.id === (l.source === hover.id ? l.target : l.source));
              return <li key={i}>{l.source === hover.id ? '→' : '←'} {other?.name} · {kindText(l.kind)}</li>;
            })}
          </ul>
        </div>
      )}
      {empty && (
        <div className="absolute inset-0 flex items-center justify-center">
          <p className="max-w-md text-center leading-7 text-white/70">아직 별이 없어요. 왼쪽 위 '별 찾기'로 기록들을 차례로 살펴보거나, 기록을 열고 오른쪽 '개념'에서 'AI로 개념 뽑기'를 하면 개념이 별이 되어 여기에 떠요.</p>
        </div>
      )}
      {walk && walkRecord && (
        <ConceptExtractModal
          key={walkRecord.id}
          source="record"
          sourceId={walkRecord.id}
          onClose={() => setWalk(null)}
          queue={{
            index: walk.index, total: walk.ids.length, title: walkRecord.title,
            next: () => setWalk(w => (w && w.index + 1 < w.ids.length ? { ...w, index: w.index + 1 } : null)),
          }}
        />
      )}
      <button onClick={() => setOpen(false)} className="absolute right-8 bottom-8 rounded-xl border border-white/15 bg-black/40 px-5 py-2.5 text-sm text-white/85 hover:bg-white/[0.06]">닫기 (Esc)</button>
    </div>,
    document.body,
  );
};
