import { useCallback, useReducer, useState } from 'react';
import {
  BEDS, EPIDEMIC_GOALS, EPIDEMIC_SIM, epidemicNews, ill, infect, newEpidemicState, PEOPLE, runEpidemic, severe, START_RULES, TOWN, vaccinate, vaccinated, type EpidemicState, type Rules,
} from '../../utils/simEpidemic';
import { carry, fresh } from '../../utils/simLab';
import { Knob } from './Knob';
import { toggle } from './lab';
import { Invite, LabFrame, type LabScope } from './LabFrame';
import { Pick } from './Pick';
import { Scene, type Point } from './Scene';
import { Strip } from './Strip';
import { useTicks } from './useTicks';

interface World { state: EpidemicState; rules: Rules }
type Action = { type: 'tick'; days: number } | { type: 'infect'; at: Point } | { type: 'vaccinate' } | { type: 'rules'; change: Partial<Rules> } | { type: 'fresh'; seed: number };
function reduce(w: World, a: Action): World {
  switch (a.type) {
    case 'tick': return { ...w, state: runEpidemic(w.state, w.rules, a.days) };
    case 'infect': return { ...w, state: infect(w.state, a.at.x, a.at.y) };
    case 'vaccinate': return { ...w, state: vaccinate(w.state) };
    case 'rules': return { ...w, rules: { ...w.rules, ...a.change } };
    case 'fresh': return { rules: START_RULES, state: carry(newEpidemicState(a.seed), w.state) };
  }
}

const UNIT = 20, W = TOWN.w * UNIT, H = TOWN.h * UNIT;

function drawTown(g: CanvasRenderingContext2D, { state, rules }: World) {
  g.fillStyle = '#10151c'; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.035)';
  for (let x = 0; x < 5; x++) for (let y = 0; y < 3; y++) g.fillRect(x * 160 + 14, y * 160 + 14, 132, 132);
  for (const p of state.people) {
    const x = p.x * UNIT, y = p.y * UNIT;
    if (p.health === 'ill') { g.fillStyle = 'rgba(240,84,72,0.13)'; g.beginPath(); g.arc(x, y, 1.15 * UNIT, 0, 7); g.fill(); }
    g.fillStyle = p.health === 'ill' ? '#f05448' : p.health === 'immune' ? '#3f8f7a' : '#cfd6e0';
    g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
    if (p.vaccine) { g.strokeStyle = '#8fe3c8'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 6.5, 0, 7); g.stroke(); }
    if (p.health === 'ill' && p.severe) { g.fillStyle = 'white'; g.fillRect(x - 3, y - 1, 6, 2); g.fillRect(x - 1, y - 3, 2, 6); }
    if (p.mask < rules.masks) { g.fillStyle = '#7fc4ff'; g.fillRect(x - 3.5, y + 0.8, 7, 2.6); }
  }
}

const KEY: [string, string][] = [['#cfd6e0', '걸릴 수 있음'], ['#f05448', '아픔'], ['#3f8f7a', '면역']];

/** A town to let an illness into, and to hold it back. */
export function EpidemicLab({ scope }: { scope: LabScope }) {
  const [world, dispatch] = useReducer(reduce, undefined, (): World => ({ state: newEpidemicState(), rules: START_RULES }));
  const [speed, setSpeed] = useState(1);
  useTicks(speed, useCallback(days => dispatch({ type: 'tick', days }), []));
  const { state, rules } = world;
  const change = (c: Partial<Rules>) => dispatch({ type: 'rules', change: c });
  const sick = ill(state), bad = severe(state), shots = vaccinated(state);
  return (
    <LabFrame scope={scope} sim={EPIDEMIC_SIM} goals={EPIDEMIC_GOALS} state={state} news={fresh(state, 8) ?? epidemicNews(state)}
      summary="마을에 병을 들여보내고 만남, 마스크, 백신을 바꾸며 유행이 어떻게 커지고 꺾이는지 확인했다."
      speeds={[3, '3배 빠르게']} speed={speed} onSpeed={setSpeed} onFresh={() => dispatch({ type: 'fresh', seed: Math.floor(Math.random() * 1e6) + 1 })}
      about="특정한 병이 아닌 가상의 병이에요. 실제로는 병마다 옮는 정도가 다르고, 백신과 마스크의 효과와 면역이 이어지는 기간도 달라요."
      scene={<>
        <Scene w={W} h={H} cursor="cursor-crosshair" label={`마을 사람 ${PEOPLE}명. 아픈 사람 ${sick}명`} draw={g => drawTown(g, world)} onDown={p => dispatch({ type: 'infect', at: { x: p.x / UNIT, y: p.y / UNIT } })} />
        {state.caught === 0 && <Invite>마을을 누르면 그곳의 세 사람이 병에 걸려요.</Invite>}
        <p className="mt-2 flex gap-5 text-sm text-white/70">{KEY.map(([color, name]) => <span key={name}><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />{name}</span>)}</p>
      </>}
      side={<>
        <Knob label="만남" value={rules.contact} text={rules.contact === 100 ? '평소대로' : `평소의 ${rules.contact}%`} range={{ min: 10, max: 100, step: 5 }} onChange={contact => change({ contact })} />
        <div className="mt-5"><Pick label="마스크" value={rules.masks} options={[[0, '안 씀'], [0.5, '절반'], [1, '모두']]} onPick={masks => change({ masks })} /></div>
        <button onClick={() => dispatch({ type: 'vaccinate' })} className={`mt-4 w-full ${toggle(false)} !text-center`}>백신 놓기 <span className="text-white/50">지금까지 {Math.round((100 * shots) / PEOPLE)}%</span></button>
        <div className="mt-6 space-y-2">
          <Strip name="아픈 사람" value={`${sick}명`} points={state.history.map(p => p.ill)} color="#f05448" room={160} />
          <Strip name={`중환자 / 병상`} value={`${bad} / ${BEDS}`} points={state.history.map(p => p.severe)} color={bad > BEDS ? '#ffb454' : '#cfd6e0'} room={160} />
        </div>
      </>} />
  );
}
