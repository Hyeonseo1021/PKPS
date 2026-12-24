import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { PLANET_KINDS, planetLook } from '../utils/planetSurface';
import { buildTimelapse, dayLabel, type LapseFrame } from '../utils/timelapse';

const STAGE_LIGHT = [0.25, 0.55, 0.8, 1];

/** Seconds the whole film takes: longer for a longer history, within bounds. */
const filmSeconds = (days: number) => Math.max(6, Math.min(20, days * 0.35));

function draw(ctx: CanvasRenderingContext2D, w: number, h: number, frame: LapseFrame, colors: Map<string, string>, order: string[], t: number) {
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2;
  // Wide ellipses that use the frame: x radius from the width, squashed so they fit the height.
  const maxR = Math.min(w * 0.46, (h * 0.44) / 0.55);
  // The sun.
  const sun = ctx.createRadialGradient(cx, cy, 0, cx, cy, 56);
  sun.addColorStop(0, 'rgba(255,214,120,1)'); sun.addColorStop(0.45, 'rgba(255,170,60,0.9)'); sun.addColorStop(1, 'rgba(255,140,40,0)');
  ctx.fillStyle = sun; ctx.beginPath(); ctx.arc(cx, cy, 56, 0, Math.PI * 2); ctx.fill();

  const total = Math.max(1, order.length);
  frame.planets.forEach(planet => {
    const slot = order.indexOf(planet.id);
    const r = 90 + (maxR - 90) * ((slot + 1) / total);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
    const angle = t * (0.5 / (1 + slot * 0.35)) + slot * 2.1;
    const px = cx + Math.cos(angle) * r, py = cy + Math.sin(angle) * r * 0.55;
    const size = 12 + Math.min(planet.moons.length, 6) * 1.5;
    const color = colors.get(planet.id) ?? '#8d949c';
    const glow = ctx.createRadialGradient(px, py, 0, px, py, size * 2.4);
    glow.addColorStop(0, `${color}55`); glow.addColorStop(1, `${color}00`);
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(px, py, size * 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(px, py, size, 0, Math.PI * 2); ctx.fill();
    planet.moons.forEach((moon, i) => {
      const mr = size + 12 + i * 7;
      const ma = t * (1.4 - i * 0.08) + i * 1.7;
      const mx = px + Math.cos(ma) * mr, my = py + Math.sin(ma) * mr * 0.7;
      const light = STAGE_LIGHT[moon.stage];
      if (moon.stage === 3) {
        ctx.fillStyle = 'rgba(255,224,150,0.25)'; ctx.beginPath(); ctx.arc(mx, my, 7, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = `rgba(${moon.stage >= 2 ? '255,230,170' : '210,220,235'},${light})`;
      ctx.beginPath(); ctx.arc(mx, my, 2.6 + moon.stage, 0, Math.PI * 2); ctx.fill();
    });
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = '14px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(planet.name, px, py + size + 34);
  });
}

function Film({ onClose }: { onClose: () => void }) {
  const planets = useAppStore(s => s.planets);
  const records = useAppStore(s => s.knowledgeRecords);
  const terms = useAppStore(s => s.terms);
  const stats = useAppStore(s => s.studyStats);
  const lapse = useMemo(() => buildTimelapse(planets, records, terms, stats?.days ?? []), [planets, records, terms, stats]);
  // Planets keep the order in which they first appeared, so orbits don't jump.
  const order = useMemo(() => {
    const ids: string[] = [];
    for (let i = 0; i < lapse.days.length; i++) for (const p of lapse.frameAt(i).planets) if (!ids.includes(p.id)) ids.push(p.id);
    return ids;
  }, [lapse]);
  const colors = useMemo(() => new Map(planets.map(p => {
    const kind = planetLook(p.id, p.color, p.surfaceKind).kind;
    return [p.id, PLANET_KINDS.find(k => k.kind === kind)?.swatch ?? '#8d949c'];
  })), [planets]);

  const last = Math.max(0, lapse.days.length - 1);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(lapse.days.length > 1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pos = useRef(0);
  const frame = lapse.days.length ? lapse.frameAt(position) : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === ' ') { e.preventDefault(); setPlaying(p => !p); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // The film's clock: moves the position while playing, and keeps the planets turning.
  useEffect(() => {
    let raf = 0;
    let prev = performance.now();
    const speed = last / filmSeconds(lapse.days.length);
    const tick = (now: number) => {
      const dt = (now - prev) / 1000;
      prev = now;
      if (playing && last > 0) {
        pos.current = Math.min(last, pos.current + dt * speed);
        setPosition(pos.current);
        if (pos.current >= last) setPlaying(false);
      }
      const c = canvas.current;
      const ctx = c?.getContext('2d');
      if (c && ctx && lapse.days.length) {
        const dpr = window.devicePixelRatio || 1;
        const w = c.clientWidth, h = c.clientHeight;
        if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        draw(ctx, w, h, lapse.frameAt(pos.current), colors, order, now / 1000);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, last, lapse, colors, order]);

  // The ticker: the last few things that happened up to the day shown.
  const dayIndex = Math.floor(position);
  const events = useMemo(() => {
    const out: string[] = [];
    for (let i = dayIndex; i >= 0 && out.length < 4; i--) {
      for (const e of lapse.frameAt(i).events) if (out.length < 4) out.push(`${dayLabel(e.day)} · ${e.text}`);
    }
    return out;
  }, [lapse, dayIndex]);

  const seek = (value: number) => { pos.current = value; setPosition(value); };

  return (
    <div className="fixed inset-0 z-[870] flex items-center justify-center bg-black/80 p-6 backdrop-blur-md" onClick={onClose}>
      <div className="flex max-h-[92vh] w-[min(64rem,96vw)] flex-col rounded-3xl border border-white/10 bg-[#070b16]/95 p-8 text-white shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm tracking-widest text-hologram-cyan/80">우주 타임랩스</p>
            <h2 className="mt-1 text-3xl tabular-nums">{frame ? dayLabel(frame.day) : '아직 기록이 없어요'}</h2>
            {frame && <p className="mt-1 text-white/60">기록 {frame.notes}개 · 용어 {frame.terms}개 · 공부한 날 {frame.studyDays}일</p>}
          </div>
          <button onClick={onClose} className="shrink-0 rounded-xl px-4 py-2 text-white/70 hover:text-white">닫기</button>
        </div>

        {lapse.days.length === 0 ? (
          <p className="mt-8 text-white/60">기록을 남기고 공부하면 태양계가 자라는 과정을 여기서 돌려 볼 수 있어요.</p>
        ) : (
          <>
            <div className="relative mt-5 min-h-0 flex-1">
              <canvas ref={canvas} className="h-[min(56vh,34rem)] w-full rounded-2xl border border-white/10 bg-black/40" />
              {events.length > 0 && (
                <ul className="pointer-events-none absolute bottom-4 left-4 space-y-1 text-sm">
                  {events.map((e, i) => <li key={`${e}-${i}`} className={i === 0 ? 'text-white/90' : 'text-white/45'}>{e}</li>)}
                </ul>
              )}
            </div>
            <div className="mt-5 flex items-center gap-4">
              <button
                onClick={() => { if (!playing && pos.current >= last) seek(0); setPlaying(p => !p); }}
                className={`shrink-0 rounded-xl px-5 py-2.5 font-medium ${playing ? 'bg-white/10 text-white hover:bg-white/15' : 'bg-hologram-cyan text-black hover:bg-white'}`}
              >
                {playing ? '일시정지' : position >= last ? '처음부터' : '재생'}
              </button>
              <input
                type="range" min={0} max={last} step={0.01} value={position}
                onChange={e => { setPlaying(false); seek(Number(e.target.value)); }}
                aria-label="날짜 옮기기"
                className="flex-1 accent-[var(--accent)]"
              />
              <span className="shrink-0 text-sm tabular-nums text-white/55">{Math.floor(position) + 1} / {lapse.days.length}일</span>
            </div>
            <p className="mt-3 text-xs text-white/40">무언가 한 날마다 같은 시간씩 보여 줘요. 위성의 밝기는 그날까지 쌓인 기록과 지금의 이해도로 계산해요. Space로 재생·일시정지.</p>
          </>
        )}
      </div>
    </div>
  );
}

/** The time-lapse, from the weekly report or the feature guide. */
export const Timelapse = () => {
  const open = useAppStore(s => s.timelapseOpen);
  const setOpen = useAppStore(s => s.setTimelapseOpen);
  if (!open) return null;
  return createPortal(<Film onClose={() => setOpen(false)} />, document.body);
};
