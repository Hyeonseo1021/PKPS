import { useEffect, useRef, useState } from 'react';

// Drawn at twice the old pad's size so it stays sharp when shown large.
const WIDTH = 1600;
const HEIGHT = 1000;
const UNDO_LIMIT = 30;
const SIZES = [{ label: '가늘게', pen: 4, eraser: 24 }, { label: '보통', pen: 8, eraser: 52 }, { label: '굵게', pen: 16, eraser: 100 }];
const themeColor = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** The hand-drawing pad: pen or eraser, three thicknesses, a few colours, undo (Ctrl+Z) and clear.
 *  Works with a mouse, a pen or a finger. E switches pen and eraser. */
export const DrawingPad = ({ onInsert, onCancel }: { onInsert: (dataUrl: string) => void; onCancel: () => void }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const history = useRef<ImageData[]>([]);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [size, setSize] = useState(1);
  const colors = useState(() => [themeColor('--accent', '#bfe0ff'), '#f2f3f5', '#ffd166', '#ff6b6b', '#7ee081'])[0];
  const [color, setColor] = useState(colors[0]);
  const [undoCount, setUndoCount] = useState(0);

  const context = () => canvasRef.current?.getContext('2d') ?? null;
  const pointOf = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - rect.left) * (WIDTH / rect.width), y: (e.clientY - rect.top) * (HEIGHT / rect.height) };
  };

  const remember = () => {
    const ctx = context();
    if (!ctx) return;
    history.current.push(ctx.getImageData(0, 0, WIDTH, HEIGHT));
    if (history.current.length > UNDO_LIMIT) history.current.shift();
    setUndoCount(history.current.length);
  };

  const undo = () => {
    const ctx = context();
    const previous = history.current.pop();
    if (!ctx || !previous) return;
    ctx.putImageData(previous, 0, 0);
    setUndoCount(history.current.length);
  };

  const clear = () => {
    const ctx = context();
    if (!ctx) return;
    remember();
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
  };

  const stroke = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const ctx = context();
    if (!ctx) return;
    const eraser = tool === 'eraser';
    ctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over';
    ctx.strokeStyle = color;
    ctx.lineWidth = eraser ? SIZES[size].eraser : SIZES[size].pen;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  };

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    remember();
    const p = pointOf(e);
    last.current = p;
    stroke(p, p);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!last.current) return;
    const p = pointOf(e);
    stroke(last.current, p);
    last.current = p;
  };
  const end = () => { last.current = null; };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      if (e.key.toLowerCase() === 'e' && !e.ctrlKey) setTool(t => (t === 'eraser' ? 'pen' : 'eraser'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const insert = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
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
      <div className="flex max-w-[97vw] flex-col rounded-2xl border border-white/10 bg-panel p-5 shadow-2xl">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h3 className="note-serif mr-3 text-xl text-white">손그림</h3>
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
          <button onClick={undo} disabled={undoCount === 0} className={`${chip(false)} disabled:opacity-40`} title="Ctrl+Z">↶ 되돌리기</button>
          <button onClick={clear} className={chip(false)}>모두 지우기</button>
        </div>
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
        <div className="mt-4 flex w-full justify-end gap-4">
          <button onClick={onCancel} className="rounded-lg px-4 py-2 text-sm text-white/70 transition-colors hover:text-white">취소</button>
          <button onClick={insert} className="rounded-lg bg-hologram-cyan px-5 py-2 text-sm font-medium text-black transition-colors hover:bg-white">
            기록에 넣기
          </button>
        </div>
      </div>
    </div>
  );
};
