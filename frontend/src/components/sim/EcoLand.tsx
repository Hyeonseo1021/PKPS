import { useEffect, useRef } from 'react';
import { count, LAND, type Animal, type EcoState } from '../../utils/simEco';

const SCALE = 24, W = LAND.w * SCALE, H = LAND.h * SCALE;
const mix = (a: number[], b: number[], k: number) => a.map((v, i) => v + (b[i] - v) * k);
const SOIL = [96, 74, 52], GREEN = [62, 118, 58], SNOW = [226, 232, 240], BROWN = [150, 104, 66], WHITE = [250, 250, 252];
const rgb = (c: number[]) => `rgb(${c.map(Math.round).join(' ')})`;

function drawGround(g: CanvasRenderingContext2D, small: HTMLCanvasElement, state: EcoState) {
  const s = small.getContext('2d')!;
  const image = s.createImageData(LAND.w, LAND.h);
  state.grass.forEach((grass, i) => {
    // Under snow the grass still shows a little, so that a bare patch can be told from a green one.
    const c = mix(mix(SOIL, GREEN, Math.min(1, grass * 1.15)), SNOW, state.snow * 0.86);
    image.data.set([c[0], c[1], c[2], 255], i * 4);
  });
  s.putImageData(image, 0, 0);
  g.imageSmoothingEnabled = true;
  g.drawImage(small, 0, 0, W, H);
}

function drawAnimal(g: CanvasRenderingContext2D, a: Animal, x: number, y: number) {
  const grown = 1.4 * Math.min(1, 0.6 + a.age / 12);
  g.save();
  g.translate(x * SCALE, y * SCALE);
  if (Math.cos(a.heading) < 0) g.scale(-1, 1);
  g.scale(grown, grown);
  g.beginPath();
  if (a.kind === 'rabbit') {
    g.fillStyle = rgb(mix(BROWN, WHITE, a.coat)); g.strokeStyle = 'rgba(30,22,16,0.55)'; g.lineWidth = 0.8;
    g.ellipse(0, 0, 6.5, 4.6, 0, 0, 7); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(6, -3, 3.3, 3, 0, 0, 7); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(4.6, -8, 1.3, 3.6, -0.25, 0, 7); g.ellipse(7, -8, 1.3, 3.6, 0.1, 0, 7); g.fill(); g.stroke();
  } else {
    g.fillStyle = '#e2662c'; g.strokeStyle = 'rgba(40,14,4,0.7)'; g.lineWidth = 1;
    g.ellipse(-14, -1, 8, 3.4, 0.25, 0, 7); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(0, 0, 10.5, 5.4, 0, 0, 7); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(7, -7); g.lineTo(8.5, -12); g.lineTo(11.5, -8); g.lineTo(14, -11.5); g.lineTo(15, -6); g.lineTo(20, -2); g.lineTo(11, 1); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(-20, -2.5, 2.6, 2, 0.3, 0, 7); g.fill();
  }
  g.restore();
}

/** The land from above. A click lets something out there. Animals glide between the simulation's steps. */
export function EcoLand({ state, step, onTouch }: { state: EcoState; step: number; onTouch: (x: number, y: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef({ state, at: 0, from: new Map<number, Animal>() });

  useEffect(() => {
    now.current = { state, at: performance.now(), from: new Map(now.current.state.animals.map(a => [a.id, a])) };
  }, [state]);

  useEffect(() => {
    const g = canvas.current?.getContext('2d');
    if (!g) return;
    const small = document.createElement('canvas');
    small.width = LAND.w; small.height = LAND.h;
    let frame = 0;
    const loop = (time: number) => {
      const { state: s, at, from } = now.current;
      const k = Math.min(1, Math.max(0, (time - at) / step));
      drawGround(g, small, s);
      for (const a of s.animals) {
        const old = from.get(a.id) ?? a;
        drawAnimal(g, a, old.x + (a.x - old.x) * k, old.y + (a.y - old.y) * k);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [step]);

  return (
    <canvas ref={canvas} width={W} height={H} tabIndex={0} role="button"
      aria-label={`땅. 토끼 ${count(state, 'rabbit')}마리, 여우 ${count(state, 'fox')}마리. 누르면 그 자리에 풀어 놓아요.`}
      className="w-full cursor-crosshair rounded-2xl border border-white/10 outline-none focus-visible:border-white"
      onPointerDown={e => { const box = e.currentTarget.getBoundingClientRect(); onTouch(((e.clientX - box.left) / box.width) * LAND.w, ((e.clientY - box.top) / box.height) * LAND.h); }}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTouch(Math.random() * LAND.w, Math.random() * LAND.h); } }} />
  );
}
