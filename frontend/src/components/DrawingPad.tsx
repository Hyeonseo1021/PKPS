import { useCallback, useEffect, useRef, useState } from 'react';
import { fitInside, segments, visibleStrokes, widthAt, type Segment, type Stroke, type StrokePoint } from '../utils/sketchStrokes';

// Drawn at twice the old pad's size so it stays sharp when shown large.
const WIDTH = 1600;
const HEIGHT = 1000;
const SIZES = [{ label: '가늘게', pen: 4, eraser: 24 }, { label: '보통', pen: 8, eraser: 52 }, { label: '굵게', pen: 16, eraser: 100 }];
const themeColor = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

type Line = Exclude<Stroke, { kind: 'clear' }>;

function paint(ctx: CanvasRenderingContext2D, line: Line, pieces: Segment[]) {
  ctx.globalCompositeOperation = line.kind === 'eraser' ? 'destination-out' : 'source-over';
  ctx.strokeStyle = line.color;
  ctx.fillStyle = line.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of pieces) {
    if (s.from.x === s.to.x && s.from.y === s.to.y && s.ctrl.x === s.to.x && s.ctrl.y === s.to.y) {
      ctx.beginPath();
      ctx.arc(s.to.x, s.to.y, s.w / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.lineWidth = s.w;
    ctx.beginPath();
    ctx.moveTo(s.from.x, s.from.y);
    ctx.quadraticCurveTo(s.ctrl.x, s.ctrl.y, s.to.x, s.to.y);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}

/** The hand-drawing pad: pen or eraser, three thicknesses, a few colours, undo (Ctrl+Z) and clear.
 *  Works with a mouse, a pen (lighter press, thinner line) or a finger. E switches pen and eraser.
 *  With `initial`, an existing sketch is opened to be drawn on further. */
export const DrawingPad = ({ initial, onInsert, onCancel }: { initial?: string; onInsert: (dataUrl: string) => void; onCancel: () => void }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const drawing = useRef<{ line: Line; pointerId: number } | null>(null);
  const base = useRef<ImageBitmap | null>(null);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [size, setSize] = useState(1);
  const colors = useState(() => [themeColor('--accent', '#bfe0ff'), '#f2f3f5', '#ffd166', '#ff6b6b', '#7ee081'])[0];
  const [color, setColor] = useState(colors[0]);
  const [strokeCount, setStrokeCount] = useState(0);
  const [loading, setLoading] = useState(Boolean(initial));
  const [loadError, setLoadError] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);

  const redraw = useCallback(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    const shown = visibleStrokes(strokes.current);
    if (shown.base && base.current) {
      const at = fitInside(base.current.width, base.current.height, WIDTH, HEIGHT);
      ctx.drawImage(base.current, at.x, at.y, at.w, at.h);
    }
    for (const line of shown.strokes) paint(ctx, line, segments(line.points));
  }, []);

  // An existing sketch: fetched as data (not an <img>) so the pad can still be saved afterwards.
  useEffect(() => {
    if (!initial) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(initial);
        if (!res.ok) throw new Error(String(res.status));
        const picture = await createImageBitmap(await res.blob());
        if (cancelled) { picture.close(); return; }
        base.current = picture;
        redraw();
      } catch {
        if (!cancelled) setLoadError('그림을 불러오지 못했어요. 백엔드 연결을 확인해 주세요.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; base.current?.close(); base.current = null; };
  }, [initial, redraw]);

  const changed = () => setStrokeCount(strokes.current.length);
  const pointOf = (e: PointerEvent | React.PointerEvent<HTMLCanvasElement>, rect: DOMRect): StrokePoint => ({
    x: (e.clientX - rect.left) * (WIDTH / rect.width),
    y: (e.clientY - rect.top) * (HEIGHT / rect.height),
    w: widthAt(tool === 'eraser' ? SIZES[size].eraser : SIZES[size].pen, e.pointerType, e.pressure),
  });

  const undo = useCallback(() => {
    if (drawing.current || strokes.current.length === 0) return;
    strokes.current.pop();
    redraw();
    setStrokeCount(strokes.current.length);
  }, [redraw]);

  const clear = () => {
    const shown = visibleStrokes(strokes.current);
    if (shown.strokes.length === 0 && !(shown.base && base.current)) return;
    strokes.current.push({ kind: 'clear' });
    redraw();
    changed();
  };

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || drawing.current || loading) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const line: Line = { kind: tool, color, points: [pointOf(e, e.currentTarget.getBoundingClientRect())] };
    drawing.current = { line, pointerId: e.pointerId };
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const current = drawing.current;
    const ctx = canvasRef.current?.getContext('2d');
    if (!current || current.pointerId !== e.pointerId || !ctx) return;
    const rect = e.currentTarget.getBoundingClientRect();
    // Every position the pen passed since the last frame, not only the last one: smooth fast strokes.
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const ev of events.length > 0 ? events : [e.nativeEvent]) {
      const points = current.line.points;
      points.push(pointOf(ev, rect));
      const n = points.length;
      paint(ctx, current.line, segments(points, false, n === 2 ? 0 : n - 2));
    }
  };
  const end = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const current = drawing.current;
    const ctx = canvasRef.current?.getContext('2d');
    if (!current || current.pointerId !== e.pointerId) return;
    drawing.current = null;
    const points = current.line.points;
    if (ctx) paint(ctx, current.line, points.length === 1 ? segments(points) : segments(points, true, points.length - 1).slice(-1));
    strokes.current.push(current.line);
    changed();
  };

  const hasWork = strokeCount > 0;
  const cancel = useCallback(() => {
    if (hasWork) setConfirmLeave(true); else onCancel();
  }, [hasWork, onCancel]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); if (confirmLeave) setConfirmLeave(false); else cancel(); return; }
      if (confirmLeave) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      else if (e.key.toLowerCase() === 'e' && !e.ctrlKey && !e.metaKey && !e.altKey) setTool(t => (t === 'eraser' ? 'pen' : 'eraser'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cancel, confirmLeave, undo]);

  const insert = () => {
    const canvas = canvasRef.current;
    if (!canvas || loading) return;
    // Erased parts are see-through; fill the page colour behind so the picture reads the same in the note.
    const flat = document.createElement('canvas');
    flat.width = WIDTH;
    flat.height = HEIGHT;
    const ctx = flat.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = themeColor('--bg', '#0a0b0d');
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.drawImage(canvas, 0, 0);
    onInsert(flat.toDataURL('image/png'));
  };

  const chip = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm transition-colors ${active ? 'bg-white/15 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white'}`;

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/80 backdrop-blur-md">
      <div className="relative flex max-w-[97vw] flex-col rounded-3xl border border-white/10 bg-[#070b16]/95 p-5 shadow-2xl">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h3 className="note-serif mr-3 text-xl text-white">{initial ? '손그림 고치기' : '손그림'}</h3>
          <button onClick={() => setTool('pen')} className={chip(tool === 'pen')}>펜</button>
          <button onClick={() => setTool('eraser')} className={chip(tool === 'eraser')} title="E 키로도 바꿀 수 있어요">지우개</button>
          <span className="mx-1 h-5 w-px bg-white/15" />
          {SIZES.map((s, i) => <button key={s.label} onClick={() => setSize(i)} className={chip(size === i)}>{s.label}</button>)}
          <span className="mx-1 h-5 w-px bg-white/15" />
          {colors.map(c => (
            <button
              key={c}
              onClick={() => { setColor(c); setTool('pen'); }}
              aria-label="펜 색"
              className={`h-6 w-6 rounded-full border-2 ${color === c && tool === 'pen' ? 'border-white' : 'border-transparent'}`}
              style={{ background: c }}
            />
          ))}
          <span className="mx-1 h-5 w-px bg-white/15" />
          <button onClick={undo} disabled={strokeCount === 0} className={`${chip(false)} disabled:opacity-40`} title="Ctrl+Z">↶ 되돌리기</button>
          <button onClick={clear} className={chip(false)}>모두 지우기</button>
        </div>
        <div className="relative">
          <canvas
            ref={canvasRef}
            width={WIDTH}
            height={HEIGHT}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            className={`touch-none rounded-xl border border-white/10 bg-base ${tool === 'eraser' ? 'cursor-cell' : 'cursor-crosshair'}`}
            // As big as the window allows, leaving room for the tool bar and buttons.
            style={{ aspectRatio: `${WIDTH} / ${HEIGHT}`, width: `min(94vw, calc((100vh - 190px) * ${WIDTH / HEIGHT}))` }}
          />
          {(loading || loadError) && (
            <p className={`absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm ${loadError ? 'text-danger' : 'text-white/60'}`}>
              {loadError || '그림을 불러오는 중…'}
            </p>
          )}
        </div>
        <div className="mt-4 flex w-full items-center justify-end gap-4">
          {confirmLeave ? (
            <div role="alertdialog" aria-label="그린 것 버리기" className="flex items-center gap-3">
              <span className="text-sm text-white/85">그린 것을 버릴까요?</span>
              <button autoFocus onClick={() => setConfirmLeave(false)} className="rounded-lg px-4 py-2 text-sm text-white/80 transition-colors hover:bg-white/10 hover:text-white">계속 그리기</button>
              <button onClick={onCancel} className="rounded-lg px-4 py-2 text-sm text-danger transition-colors hover:bg-danger/10">버리기</button>
            </div>
          ) : (
            <>
              <button onClick={cancel} className="rounded-lg px-4 py-2 text-sm text-white/70 transition-colors hover:text-white" title="Esc">취소</button>
              <button onClick={insert} disabled={loading} className="rounded-lg bg-hologram-cyan px-5 py-2 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-40">
                {initial ? '고친 그림으로 바꾸기' : '기록에 넣기'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
