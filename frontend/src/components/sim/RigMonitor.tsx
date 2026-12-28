import { useEffect, useRef } from 'react';
import { DISKS, RENDER_WORK, type Controls, type Rig, type RigState } from '../../utils/simRig';

const W = 480, H = 270;

function drawRoad(g: CanvasRenderingContext2D, t: number) {
  const sky = g.createLinearGradient(0, 0, 0, H * 0.5);
  sky.addColorStop(0, '#141a3a'); sky.addColorStop(1, '#7c5a86');
  g.fillStyle = sky; g.fillRect(0, 0, W, H * 0.5);
  g.fillStyle = '#10202a'; g.fillRect(0, H * 0.5, W, H * 0.5);
  const bend = Math.sin(t * 0.5) * 70;
  // From far to near: each strip of road is wider and lower.
  for (let i = 0; i < 60; i++) {
    const near = i / 60, y = H * 0.5 + near * near * H * 0.5, h = H * 0.02 + near * 3, half = 8 + near * near * 230;
    const x = W / 2 + bend * (1 - near) ** 2;
    const stripe = Math.floor(6 / (near + 0.08) + t * 9) % 2 === 0;
    g.fillStyle = stripe ? '#2b2f38' : '#262a32'; g.fillRect(x - half, y, half * 2, h);
    g.fillStyle = stripe ? '#e9e9ee' : '#c2504a'; g.fillRect(x - half - half * 0.08, y, half * 0.08, h); g.fillRect(x + half, y, half * 0.08, h);
    if (stripe) { g.fillStyle = '#e8d9a0'; g.fillRect(x - half * 0.02, y, half * 0.04, h); }
  }
  for (let i = 0; i < 6; i++) {
    const near = ((t * 0.55 + i / 6) % 1) ** 2, y = H * 0.5 + near * H * 0.5, size = 6 + near * 120, side = i % 2 ? 1 : -1;
    const x = W / 2 + bend * (1 - Math.sqrt(near)) ** 2 + side * (20 + near * 330);
    g.fillStyle = '#1d5a4a'; g.beginPath(); g.moveTo(x, y - size); g.lineTo(x - size * 0.35, y); g.lineTo(x + size * 0.35, y); g.fill();
  }
  g.fillStyle = '#5aa9ff'; g.fillRect(W / 2 - 34, H - 52, 68, 26); g.fillStyle = '#10141c'; g.fillRect(W / 2 - 24, H - 66, 48, 18);
  g.fillStyle = '#ff6b5e'; g.fillRect(W / 2 - 32, H - 40, 12, 6); g.fillRect(W / 2 + 20, H - 40, 12, 6);
}

/** What the PC shows. The game is redrawn as many times a second as the simulated machine manages. */
export function RigMonitor({ rig, controls, state }: { rig: Rig; controls: Controls; state: RigState }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fps = useRef(0);
  const game = state.power === 'on' && controls.apps.includes('game');
  useEffect(() => { fps.current = state.fps; }, [state.fps]);

  useEffect(() => {
    const g = canvas.current?.getContext('2d');
    if (!g || !game) return;
    let frame = 0, drawn = -Infinity;
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (now - drawn < 1000 / Math.max(0.5, fps.current) - 2) return;
      drawn = now;
      drawRoad(g, now / 1000);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [game]);

  const others = controls.apps.filter(a => a !== 'game');
  return (
    <div className="relative aspect-video overflow-hidden rounded-xl border-4 border-[#20242c] bg-black" role="img"
      aria-label={state.power === 'off' ? '꺼진 모니터' : state.power === 'booting' ? (state.fault ? '켜지지 않는 PC' : '켜지는 중') : game ? `게임 화면, 초당 ${Math.round(state.fps)}장` : '바탕 화면'}>
      <canvas ref={canvas} width={W} height={H} className={`h-full w-full ${game ? '' : 'hidden'}`} />
      {state.power === 'off' && <p className="absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-white/50">{state.halt ? '신호 없음' : '전원이 꺼져 있어요'}</p>}
      {state.power === 'booting' && state.fault && <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-white/50">{state.fault === 'disk' ? '부팅할 장치를 찾지 못했습니다.' : '신호 없음'}</p>}
      {state.power === 'booting' && !state.fault && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-white/70">켜지는 중
          <span className="h-1 w-24 overflow-hidden rounded-full bg-white/20"><span className="block h-full bg-hologram-cyan" style={{ width: `${(100 * state.booted) / DISKS[rig.disk].boot}%` }} /></span>
        </div>
      )}
      {state.power === 'on' && !game && <div className="absolute inset-0 bg-gradient-to-br from-[#16264a] to-[#3a2850]" />}
      {game && <p className="absolute left-2 top-1.5 rounded bg-black/60 px-2 py-0.5 tabular-nums">{Math.round(state.fps)} fps</p>}
      {state.power === 'on' && others.length > 0 && (
        <div className="absolute bottom-2 left-2 w-32 space-y-1.5">
          {others.includes('render') && (
            <div className="rounded bg-black/70 px-2.5 py-1.5 text-xs">영상 변환 {Math.floor((100 * state.render) / RENDER_WORK)}%
              <span className="mt-1 block h-1 overflow-hidden rounded-full bg-white/20"><span className="block h-full bg-hologram-cyan" style={{ width: `${(100 * state.render) / RENDER_WORK}%` }} /></span>
            </div>
          )}
          {others.includes('browser') && <div className="rounded bg-black/70 px-2.5 py-1.5 text-xs">브라우저: 탭 40개 열림</div>}
        </div>
      )}
    </div>
  );
}
