import { useCallback, useReducer, useState } from 'react';
import { carry, fresh } from '../../utils/simLab';
import { foresee, newSpaceState, ORBS, removeOrb, runSpace, SKY, SPACE_GOALS, SPACE_SIM, spaceNews, throwOrb, type OrbId, type SpaceState } from '../../utils/simSpace';
import { toggle } from './lab';
import { Invite, LabFrame, type LabScope } from './LabFrame';
import { Scene, type Point } from './Scene';
import { useTicks } from './useTicks';

type Action = { type: 'tick'; seconds: number } | { type: 'throw'; kind: OrbId; at: Point; v: Point } | { type: 'remove'; at: Point } | { type: 'fresh' };
function reduce(s: SpaceState, a: Action): SpaceState {
  switch (a.type) {
    case 'tick': return runSpace(s, a.seconds);
    case 'throw': return throwOrb(s, a.kind, a.at.x, a.at.y, a.v.x, a.v.y);
    case 'remove': return removeOrb(s, a.at.x, a.at.y);
    case 'fresh': return carry(newSpaceState(), s);
  }
}

const UNIT = 20, W = SKY.w * UNIT, H = SKY.h * UNIT;
/** Speed for each unit pulled. */
const PULL = 1.6;
const COLORS: Record<OrbId, string> = { comet: '#bfe6f2', planet: '#5b9be6', giant: '#d59a5c', star: '#ffd977' };
const STARS = Array.from({ length: 90 }, (_, i) => [(i * 7919) % W, (i * 5077) % H, ((i * 31) % 10) / 14]);

function drawSky(g: CanvasRenderingContext2D, s: SpaceState, aim: { kind: OrbId; at: Point; v: Point } | null) {
  g.fillStyle = '#04050c'; g.fillRect(0, 0, W, H);
  for (const [x, y, light] of STARS) { g.fillStyle = `rgba(255,255,255,${light})`; g.fillRect(x, y, 1.2, 1.2); }
  for (const o of s.orbs) {
    g.lineWidth = 1.6;
    for (let i = 2; i < o.trail.length; i += 2) {
      g.strokeStyle = COLORS[o.kind]; g.globalAlpha = (0.7 * i) / o.trail.length;
      g.beginPath(); g.moveTo(o.trail[i - 2] * UNIT, o.trail[i - 1] * UNIT); g.lineTo(o.trail[i] * UNIT, o.trail[i + 1] * UNIT); g.stroke();
    }
    g.globalAlpha = 1;
  }
  for (const o of s.orbs) {
    const x = o.x * UNIT, y = o.y * UNIT, r = o.r * UNIT;
    if (o.kind === 'star') {
      const glow = g.createRadialGradient(x, y, r * 0.6, x, y, r * 3.2);
      glow.addColorStop(0, 'rgba(255,205,110,0.55)'); glow.addColorStop(1, 'rgba(255,170,70,0)');
      g.fillStyle = glow; g.beginPath(); g.arc(x, y, r * 3.2, 0, 7); g.fill();
    }
    g.fillStyle = COLORS[o.kind]; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    if (o.id === s.focus) { g.strokeStyle = 'white'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r + 4, 0, 7); g.stroke(); }
  }
  if (!aim) return;
  const path = foresee(s, aim.kind, aim.at.x, aim.at.y, aim.v.x, aim.v.y);
  g.fillStyle = 'rgba(255,255,255,0.55)';
  for (let i = 0; i < path.length; i += 4) { g.beginPath(); g.arc(path[i] * UNIT, path[i + 1] * UNIT, 1.5, 0, 7); g.fill(); }
  const x = aim.at.x * UNIT, y = aim.at.y * UNIT;
  g.fillStyle = COLORS[aim.kind]; g.beginPath(); g.arc(x, y, ORBS[aim.kind].r * UNIT, 0, 7); g.fill();
  g.strokeStyle = '#ffd36b'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (aim.v.x / PULL) * UNIT, y + (aim.v.y / PULL) * UNIT); g.stroke();
}

/** A star to throw things around. */
export function SpaceLab({ scope }: { scope: LabScope }) {
  const [state, dispatch] = useReducer(reduce, undefined, newSpaceState);
  const [speed, setSpeed] = useState(1);
  const [tool, setTool] = useState<OrbId | 'remove'>('planet');
  const [aim, setAim] = useState<{ at: Point; v: Point } | null>(null);
  useTicks(speed, useCallback(seconds => dispatch({ type: 'tick', seconds }), []));

  const spot = (p: Point): Point => ({ x: p.x / UNIT, y: p.y / UNIT });
  const tools: [OrbId | 'remove', string][] = [...(Object.keys(ORBS) as OrbId[]).map((id): [OrbId, string] => [id, ORBS[id].name]), ['remove', '치우기']];
  const aimed = aim && tool !== 'remove' ? { ...aim, kind: tool } : null;

  return (
    <LabFrame scope={scope} sim={SPACE_SIM} goals={SPACE_GOALS} state={state}
      news={aimed ? '점선은 지금 놓으면 갈 길이에요.' : fresh(state, 5) ?? spaceNews(state)}
      summary="별 둘레에 행성을 던져 보며 중력이 만드는 낙하, 궤도, 탈출을 확인했다."
      speeds={[3, '3배 빠르게']} speed={speed} onSpeed={setSpeed} onFresh={() => dispatch({ type: 'fresh' })}
      about="화면에 담으려고 크기, 거리, 시간을 모두 줄인 모형이에요. 실제 행성은 별에 비해 훨씬 작고 멀리 있어요."
      scene={<>
        <Scene w={W} h={H} cursor="cursor-crosshair" label={`우주. 천체 ${state.orbs.length}개`} draw={g => drawSky(g, state, aimed)}
          onDown={p => { if (tool === 'remove') dispatch({ type: 'remove', at: spot(p) }); else setAim({ at: spot(p), v: { x: 0, y: 0 } }); }}
          onMove={p => { if (aim) { const to = spot(p); setAim({ ...aim, v: { x: (to.x - aim.at.x) * PULL, y: (to.y - aim.at.y) * PULL } }); } }}
          onUp={() => { if (aimed) dispatch({ type: 'throw', ...aimed }); setAim(null); }} />
        {state.nextId === 2 && !aim && <p className="pointer-events-none absolute inset-x-0 bottom-14 mx-auto w-fit rounded-xl bg-black/70 px-4 py-2">별 옆을 누르고 끌었다 놓아 보세요.</p>}
      </>}
      side={<>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="던질 것">
          {tools.map(([id, name]) => <button key={id} aria-pressed={tool === id} onClick={() => setTool(id)} className={`${toggle(tool === id)} !px-1 !text-center`}>{name}</button>)}
        </div>
        {state.orbs.length === 0 && <Invite>별이 없어요. 별을 놓아 보세요.</Invite>}
      </>} />
  );
}
