import { useCallback, useReducer, useState } from 'react';
import { carry, fresh } from '../../utils/simLab';
import {
  changed, FLOORS, GRAVITY, ground, letGo, MAX_THROW, MOTION_GOALS, MOTION_SIM, moving, newMotionState, pick, raised, runMotion, speedOf, START_SETTING, telling, THINGS, VALLEY,
  type Body, type FloorId, type GravityId, type MotionState, type Setting, type ThingId,
} from '../../utils/simMotion';
import { toggle } from './lab';
import { Invite, LabFrame, type LabScope } from './LabFrame';
import { Pick } from './Pick';
import { Scene, type Point } from './Scene';
import { useTicks } from './useTicks';

interface World { state: MotionState; setting: Setting }
type Action = { type: 'tick'; seconds: number } | { type: 'pick'; kind: ThingId; at: Point } | { type: 'let'; v: Point } | { type: 'setting'; change: Partial<Setting> } | { type: 'fresh' };

function reduce(w: World, action: Action): World {
  switch (action.type) {
    case 'tick': return { ...w, state: runMotion(w.state, w.setting, action.seconds) };
    case 'pick': return { ...w, state: pick(w.state, action.kind, action.at.x, action.at.y) };
    case 'let': return { ...w, state: letGo(w.state, w.setting, action.v.x, action.v.y) };
    case 'setting': { const setting = { ...w.setting, ...action.change }; return { setting, state: changed(w.state, setting) }; }
    case 'fresh': return { ...w, state: carry(newMotionState(), w.state) };
  }
}

const UNIT = 20, W = VALLEY.w * UNIT, H = VALLEY.h * UNIT, FLOOR_Y = H - 22;
const at = (x: number, y: number): [number, number] => [x * UNIT, FLOOR_Y - y * UNIT];
/** Metres a second for each metre pulled. */
const PULL = 2;
const SKY: Record<GravityId, [string, string]> = { moon: ['#05060c', '#12141d'], mars: ['#2b1712', '#7a4530'], earth: ['#0f2136', '#3b6483'], jupiter: ['#2a1d17', '#8a6a4c'] };
const GROUND: Record<FloorId, [string, string]> = { ice: ['#7fa9c0', '#d8eef8'], wood: ['#5a3f2a', '#a77b50'], rubber: ['#25272d', '#5b606b'] };

function drawBody(g: CanvasRenderingContext2D, b: Body, watched: boolean) {
  const r = THINGS[b.kind].r * UNIT, [x, y] = at(b.x, b.y);
  if (b.y > VALLEY.h - 1) {
    g.fillStyle = 'white'; g.beginPath(); g.moveTo(x, 6); g.lineTo(x - 6, 15); g.lineTo(x + 6, 15); g.fill();
    g.font = '12px sans-serif'; g.textAlign = 'center'; g.fillText(`${Math.round(b.y)} m`, x, 30);
    return;
  }
  g.save(); g.translate(x, y); g.rotate(-b.angle);
  g.lineWidth = watched ? 2 : 1; g.strokeStyle = watched ? 'white' : 'rgba(0,0,0,0.5)';
  if (b.kind === 'box') {
    g.fillStyle = '#c08a4e'; g.fillRect(-r, -r, r * 2, r * 2); g.strokeRect(-r, -r, r * 2, r * 2);
    g.strokeStyle = 'rgba(70,40,15,0.7)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-r, -r); g.lineTo(r, r); g.moveTo(r, -r); g.lineTo(-r, r); g.stroke();
  } else {
    g.fillStyle = b.kind === 'steel' ? '#9aa6b4' : b.kind === 'rubber' ? '#d8493f' : '#f1eee4';
    g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); g.stroke();
    // A mark that shows it turning.
    g.strokeStyle = b.kind === 'paper' ? 'rgba(120,110,90,0.8)' : 'rgba(255,255,255,0.75)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-r * 0.75, 0); g.lineTo(r * 0.75, 0); g.stroke();
  }
  g.restore();
}

function drawValley(g: CanvasRenderingContext2D, { state, setting }: World, pull: Point | null) {
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, SKY[setting.gravity][0]); sky.addColorStop(1, setting.air ? SKY[setting.gravity][1] : SKY[setting.gravity][0]);
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.font = '11px sans-serif'; g.textAlign = 'left';
  for (const m of [5, 10, 15, 20]) {
    const y = at(0, m)[1];
    g.strokeStyle = 'rgba(255,255,255,0.1)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillText(`${m} m`, 6, y - 4);
  }
  g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x <= VALLEY.w; x += 0.25) g.lineTo(...at(x, ground(x)));
  g.lineTo(W, H); g.closePath();
  g.fillStyle = GROUND[setting.floor][0]; g.fill();
  g.beginPath(); for (let x = 0; x <= VALLEY.w; x += 0.25) g.lineTo(...at(x, ground(x)));
  g.strokeStyle = GROUND[setting.floor][1]; g.lineWidth = 4; g.stroke();

  state.trail.forEach((p, i) => { g.fillStyle = `rgba(255,255,255,${(0.6 * (i + 1)) / state.trail.length})`; g.beginPath(); g.arc(...at(p.x, p.y), 2.2, 0, 7); g.fill(); });
  for (const b of state.bodies) drawBody(g, b, b.id === state.focus);
  const b = state.bodies.find(o => o.held);
  if (b && pull) {
    const k = Math.min(1, MAX_THROW / (PULL * Math.hypot(pull.x, pull.y) || 1)), [x, y] = at(b.x, b.y), [tx, ty] = at(b.x + pull.x * k, b.y + pull.y * k);
    const angle = Math.atan2(ty - y, tx - x);
    if (Math.hypot(tx - x, ty - y) < 8) return;
    g.strokeStyle = g.fillStyle = '#ffd36b'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.stroke();
    g.beginPath(); g.moveTo(tx + 9 * Math.cos(angle), ty + 9 * Math.sin(angle)); g.lineTo(tx + 7 * Math.cos(angle + 2.4), ty + 7 * Math.sin(angle + 2.4)); g.lineTo(tx + 7 * Math.cos(angle - 2.4), ty + 7 * Math.sin(angle - 2.4)); g.fill();
    g.font = '13px sans-serif'; g.textAlign = 'center'; g.fillText(`${(PULL * k * Math.hypot(pull.x, pull.y)).toFixed(0)} m/s`, tx, ty - 14);
  }
}

/** Where the energy it was let go with is now. */
function Energy({ body, setting }: { body: Body; setting: Setting }) {
  const total = Math.max(1e-6, body.energy), fast = moving(body), high = raised(body, setting);
  const parts: [string, string, number][] = [['속도', '#3987e5', fast], ['높이', '#199e70', high], ['열', '#d95926', Math.max(0, total - fast - high)]];
  const sum = parts.reduce((a, p) => a + p[2], 0) || 1;
  return (
    <div>
      <p className="mb-2 flex justify-between text-sm text-white/70"><span>처음 에너지는 지금 어디에</span><span className="tabular-nums text-white">{speedOf(body).toFixed(1)} m/s</span></p>
      <div className="flex h-4 gap-0.5 overflow-hidden rounded">{parts.map(([name, color, v]) => <span key={name} style={{ width: `${(100 * v) / sum}%`, backgroundColor: color }} />)}</div>
      <p className="mt-1.5 flex gap-4 text-sm text-white/70">{parts.map(([name, color, v]) => <span key={name}><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} />{name} {Math.round((100 * v) / sum)}%</span>)}</p>
    </div>
  );
}

/** A valley to throw, roll and slide things in. */
export function MotionLab({ scope }: { scope: LabScope }) {
  const [world, dispatch] = useReducer(reduce, undefined, (): World => ({ state: newMotionState(), setting: START_SETTING }));
  const [speed, setSpeed] = useState(1);
  const [kind, setKind] = useState<ThingId>('rubber');
  const [pull, setPull] = useState<{ from: Point; by: Point } | null>(null);
  const { state, setting } = world;
  useTicks(speed, useCallback(seconds => dispatch({ type: 'tick', seconds }), []));

  const spot = (p: Point): Point => ({ x: p.x / UNIT, y: (FLOOR_Y - p.y) / UNIT });
  const seen = state.bodies.find(b => b.id === state.focus);
  const change = (c: Partial<Setting>) => dispatch({ type: 'setting', change: c });

  return (
    <LabFrame scope={scope} sim={MOTION_SIM} goals={MOTION_GOALS} state={state} news={(!seen?.held && fresh(state, 5)) || telling(state, setting)}
      summary="물체를 던지고 굴리고 부딪쳐 보며 중력, 공기, 마찰이 움직임을 어떻게 바꾸는지 확인했다."
      speeds={[0.25, '느리게']} speed={speed} onSpeed={setSpeed} onFresh={() => dispatch({ type: 'fresh' })}
      about="물체는 부딪칠 때 모양이 바뀌지 않고, 상자는 넘어지지 않는다고 단순하게 본 모형이에요. 달과 화성에는 실제로 이만한 공기가 없어요."
      scene={<>
        <Scene w={W} h={H} cursor="cursor-crosshair" label={`골짜기. 물체 ${state.bodies.length}개`} draw={g => drawValley(g, world, pull?.by ?? null)}
          onDown={p => { const from = spot(p); dispatch({ type: 'pick', kind, at: from }); setPull({ from, by: { x: 0, y: 0 } }); }}
          onMove={p => { if (pull) { const to = spot(p); setPull({ ...pull, by: { x: to.x - pull.from.x, y: to.y - pull.from.y } }); } }}
          onUp={() => { if (!pull) return; const still = Math.hypot(pull.by.x, pull.by.y) < 0.4; dispatch({ type: 'let', v: still ? { x: 0, y: 0 } : { x: pull.by.x * PULL, y: pull.by.y * PULL } }); setPull(null); }} />
        {state.nextId === 1 && <Invite>빈 곳을 누르면 떨어지고, 끌었다 놓으면 날아가요.</Invite>}
      </>}
      side={<>
        <div className="grid grid-cols-4 gap-2" role="group" aria-label="던질 것">
          {(Object.keys(THINGS) as ThingId[]).map(id => <button key={id} title={`${THINGS[id].mass} kg`} aria-pressed={kind === id} onClick={() => setKind(id)} className={`${toggle(kind === id)} !px-1 !text-center`}>{THINGS[id].name}</button>)}
        </div>
        <div className="mt-6 space-y-3">
          <Pick label="중력" value={setting.gravity} options={(Object.keys(GRAVITY) as GravityId[]).map(id => [id, GRAVITY[id].name])} onPick={gravity => change({ gravity })} />
          <Pick label="공기" value={setting.air} options={[[true, '있음'], [false, '없음']]} onPick={air => change({ air })} />
          <Pick label="바닥" value={setting.floor} options={(Object.keys(FLOORS) as FloorId[]).map(id => [id, FLOORS[id].name])} onPick={floor => change({ floor })} />
        </div>
        {seen && !seen.held && <div className="mt-7"><Energy body={seen} setting={setting} /></div>}
      </>} />
  );
}
