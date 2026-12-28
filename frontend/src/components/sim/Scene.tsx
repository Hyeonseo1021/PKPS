import { useEffect, useRef } from 'react';

export interface Point { x: number; y: number }
type Touch = (at: Point) => void;

/** A drawing that can be touched. `draw` runs for every change; places are given in the drawing's own units. */
export function Scene({ w, h, label, draw, onDown, onMove, onUp, cursor = 'cursor-pointer' }: {
  w: number; h: number; label: string; draw: (g: CanvasRenderingContext2D) => void; onDown?: Touch; onMove?: Touch; onUp?: Touch; cursor?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = canvas.current?.getContext('2d');
    if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w * 2, h * 2);
    // Drawn at twice its size so that it stays sharp.
    g.setTransform(2, 0, 0, 2, 0, 0);
    draw(g);
  });
  const at = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * w, y: ((e.clientY - box.top) / box.height) * h };
  };
  return (
    <canvas ref={canvas} width={w * 2} height={h * 2} role="img" aria-label={label} className={`w-full touch-none rounded-2xl border border-white/12 ${cursor}`}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); onDown?.(at(e)); }}
      onPointerMove={e => onMove?.(at(e))} onPointerUp={e => onUp?.(at(e))} onPointerCancel={e => onUp?.(at(e))} />
  );
}
