import { useCallback, useReducer, useState } from 'react';
import { BOARD, FULL, GRID_GOALS, GRID_SIM, gridNews, KINDS, newGridState, onBoard, runGrid, touchGap, watts, type Gap, type GridPart, type GridState, type PartKind } from '../../utils/simGrid';
import { carry, fresh } from '../../utils/simLab';
import { toggle } from './lab';
import { LabFrame, type LabScope } from './LabFrame';
import { Scene, type Point } from './Scene';
import { useTicks } from './useTicks';

type Tool = PartKind | 'remove';
type Action = { type: 'tick'; seconds: number } | { type: 'touch'; gap: Gap; tool: Tool } | { type: 'fresh' };
function reduce(s: GridState, a: Action): GridState {
  switch (a.type) {
    case 'tick': return runGrid(s, a.seconds);
    case 'touch': return touchGap(s, a.gap, a.tool);
    case 'fresh': return carry(newGridState(), s);
  }
}

const UNIT = 96, PAD = 64, W = (BOARD.cols - 1) * UNIT + PAD * 2, H = (BOARD.rows - 1) * UNIT + PAD * 2 - 20;
const spot = (x: number, y: number): [number, number] => [PAD + x * UNIT, PAD - 10 + y * UNIT];

/** The gap nearest to a place, unless it is too far from any. */
function nearest(p: Point): Gap | null {
  const x = (p.x - PAD) / UNIT, y = (p.y - PAD + 10) / UNIT, options: [Gap, number][] = [];
  for (const way of ['r', 'd'] as const) {
    const gx = way === 'r' ? Math.floor(x) : Math.round(x), gy = way === 'r' ? Math.round(y) : Math.floor(y);
    if (onBoard(gx, gy, way)) options.push([`${gx},${gy},${way}`, way === 'r' ? Math.abs(y - gy) : Math.abs(x - gx)]);
  }
  const best = options.sort((a, b) => a[1] - b[1])[0];
  return best && best[1] < 0.36 ? best[0] : null;
}

function drawPart(g: CanvasRenderingContext2D, gap: string, p: GridPart) {
  const [x, y, way] = gap.split(',');
  g.save(); g.translate(...spot(Number(x), Number(y)));
  if (way === 'd') g.rotate(Math.PI / 2);
  const mid = UNIT / 2, half = p.kind === 'wire' ? 0 : 24;
  g.strokeStyle = '#c4814a'; g.lineWidth = 5; g.lineCap = 'round';
  g.beginPath(); g.moveTo(0, 0); g.lineTo(mid - half, 0); g.moveTo(mid + half, 0); g.lineTo(UNIT, 0); g.stroke();
  if (p.kind === 'battery') {
    const right = p.flipped ? -1 : 1;
    g.fillStyle = p.broken ? '#3a3f49' : p.strain > 0.05 ? `rgb(${70 + 170 * p.strain} 70 60)` : '#3f4a5c';
    g.fillRect(mid - 24, -14, 48, 28);
    g.fillStyle = p.broken ? '#555' : '#e0a93b'; g.fillRect(right > 0 ? mid + 8 : mid - 24, -14, 16, 28);
    g.fillStyle = '#c9cfd8'; g.fillRect(right > 0 ? mid + 24 : mid - 28, -6, 4, 12);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(mid - 22, 17, 44, 4); g.fillStyle = p.charge > 0.2 ? '#5fce8f' : '#ffb454'; g.fillRect(mid - 22, 17, 44 * p.charge, 4);
    g.save(); g.translate(mid + right * 15, 0); if (way === 'd') g.rotate(-Math.PI / 2); g.fillStyle = '#231a08'; g.font = 'bold 17px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('+', 0, 1); g.restore();
  } else if (p.kind === 'bulb') {
    const light = Math.min(2, watts(p) / FULL);
    if (light > 0.02) {
      const r = 26 + 44 * light, glow = g.createRadialGradient(mid, 0, 6, mid, 0, r);
      glow.addColorStop(0, `rgba(255,214,110,${Math.min(0.9, 0.25 + 0.6 * light)})`); glow.addColorStop(1, 'rgba(255,190,80,0)');
      g.fillStyle = glow; g.beginPath(); g.arc(mid, 0, r, 0, 7); g.fill();
    }
    g.fillStyle = p.broken ? '#23262d' : `rgb(${50 + 205 * Math.min(1, light)} ${54 + 160 * Math.min(1, light)} ${62 + 70 * Math.min(1, light)})`; g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2;
    g.beginPath(); g.arc(mid, 0, 22, 0, 7); g.fill(); g.stroke();
    g.strokeStyle = p.broken ? '#777' : light > 0.05 ? '#fff6d8' : 'rgba(255,255,255,0.6)'; g.beginPath();
    if (p.broken) { g.moveTo(mid - 20, 0); g.lineTo(mid - 7, 0); g.lineTo(mid - 4, -7); g.moveTo(mid + 4, 7); g.lineTo(mid + 7, 0); g.lineTo(mid + 20, 0); }
    else { g.moveTo(mid - 20, 0); for (let i = 0; i <= 6; i++) g.lineTo(mid - 12 + i * 4, i % 2 ? -7 : 7); g.lineTo(mid + 20, 0); }
    g.stroke();
  } else if (p.kind === 'resistor') {
    g.fillStyle = '#d3b98a'; g.fillRect(mid - 24, -9, 48, 18);
    ['#7a4a25', '#2b2b2b', '#2b2b2b', '#c9a227'].forEach((c, i) => { g.fillStyle = c; g.fillRect(mid - 17 + i * 10, -9, 4, 18); });
  } else if (p.kind === 'switch') {
    g.strokeStyle = '#d7dde6'; g.lineWidth = 5; g.beginPath(); g.moveTo(mid - 24, 0); g.lineTo(mid + (p.shut ? 24 : 16), p.shut ? 0 : -24); g.stroke();
    g.fillStyle = '#d7dde6'; for (const at of [-24, 24]) { g.beginPath(); g.arc(mid + at, 0, 5, 0, 7); g.fill(); }
  }
  if (p.amps !== 0) {
    g.fillStyle = '#ffe9a8';
    for (let i = 0; i < 4; i++) {
      const at = ((((p.moved + i / 4) % 1) + 1) % 1) * UNIT;
      if (Math.abs(at - mid) > half) { g.beginPath(); g.arc(at, 0, 3, 0, 7); g.fill(); }
    }
  }
  g.restore();
}

function drawBoard(g: CanvasRenderingContext2D, s: GridState, over: Gap | null) {
  g.fillStyle = '#0b1218'; g.fillRect(0, 0, W, H);
  if (over) {
    const [x, y, way] = over.split(','), [px, py] = spot(Number(x), Number(y));
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 16; g.lineCap = 'round'; g.beginPath(); g.moveTo(px, py); g.lineTo(px + (way === 'r' ? UNIT : 0), py + (way === 'd' ? UNIT : 0)); g.stroke();
  }
  for (const [gap, p] of Object.entries(s.parts)) drawPart(g, gap, p);
  for (let x = 0; x < BOARD.cols; x++) for (let y = 0; y < BOARD.rows; y++) { g.fillStyle = '#8b95a5'; g.beginPath(); g.arc(...spot(x, y), 4, 0, 7); g.fill(); }
}

/** A board to lay out circuits on. */
export function GridLab({ scope }: { scope: LabScope }) {
  const [state, dispatch] = useReducer(reduce, undefined, newGridState);
  const [speed, setSpeed] = useState(1);
  const [tool, setTool] = useState<Tool>('wire');
  const [over, setOver] = useState<Gap | null>(null);
  /** While pressed: laying wire or clearing goes on from gap to gap. */
  const [last, setLast] = useState<Gap | null>(null);
  useTicks(speed, useCallback(seconds => dispatch({ type: 'tick', seconds }), []));
  const tools: [Tool, string][] = [...(Object.keys(KINDS) as PartKind[]).map((id): [Tool, string] => [id, KINDS[id]]), ['remove', '치우기']];
  const under = over ? state.parts[over] : undefined;

  return (
    <LabFrame scope={scope} sim={GRID_SIM} goals={GRID_GOALS} state={state} news={fresh(state, 6) ?? gridNews(state)}
      summary="전지, 전선, 전구를 직접 이어 보며 닫힌 회로, 직렬과 병렬, 과부하와 합선을 확인했다."
      speeds={[4, '4배 빠르게']} speed={speed} onSpeed={setSpeed} onFresh={() => dispatch({ type: 'fresh' })}
      about="점은 전지의 + 쪽에서 나오는 전류의 방향이에요. 전지는 9 V, 전구와 저항은 10 Ω이고, 전구의 저항이 온도에 따라 바뀌는 것은 넣지 않았어요. 실제로 합선시키면 위험해요."
      scene={<>
        <Scene w={W} h={H} label={`회로판. ${gridNews(state)}`} draw={g => drawBoard(g, state, over)}
          onDown={p => { const gap = nearest(p); if (gap) { dispatch({ type: 'touch', gap, tool }); setLast(gap); } }}
          onMove={p => { const gap = nearest(p); setOver(gap); if (last && gap && gap !== last && (tool === 'remove' || (tool === 'wire' && !state.parts[gap]))) { dispatch({ type: 'touch', gap, tool }); setLast(gap); } }}
          onUp={() => setLast(null)} />
        {Object.keys(state.parts).length === 7 && state.log.length === 0 && !state.reached.length && <p className="pointer-events-none absolute inset-x-0 bottom-14 mx-auto w-fit rounded-xl bg-black/70 px-4 py-2">위쪽의 끊긴 곳을 눌러 전선을 이어 보세요.</p>}
      </>}
      side={<>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="놓을 것">
          {tools.map(([id, name]) => <button key={id} aria-pressed={tool === id} onClick={() => setTool(id)} className={`${toggle(tool === id)} !px-1 !text-center`}>{name}</button>)}
        </div>
        <p className="mt-4 min-h-12 text-sm leading-6 text-white/50">{under && under.kind !== 'wire' ? `${KINDS[under.kind]}: ${Math.abs(under.amps).toFixed(2)} A${under.kind === 'bulb' ? `, ${watts(under).toFixed(1)} W` : under.kind === 'battery' ? `, ${Math.round(under.charge * 100)}% 남음` : ''}` : tool === 'switch' ? '놓은 스위치를 다시 누르면 열리고 닫혀요.' : tool === 'battery' ? '놓은 전지를 다시 누르면 방향이 바뀌어요.' : '부품 위에 올리면 흐르는 전류가 보여요.'}</p>
      </>} />
  );
}
