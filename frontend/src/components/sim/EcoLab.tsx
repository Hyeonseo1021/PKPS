import { useEffect, useReducer, useState } from 'react';
import { BALANCE_DAYS, count, ECO_GOALS, ECO_SIM, grassShare, meanCoat, newEcoState, release, removeAt, runEco, START_CLIMATE, trend, type Climate, type EcoState } from '../../utils/simEco';
import { EcoLand } from './EcoLand';
import { Knob } from './Knob';
import { toggle } from './lab';
import { Invite, LabFrame, type LabScope } from './LabFrame';
import { Strip } from './Strip';

type Tool = 'rabbit' | 'fox' | 'remove';
interface World { state: EcoState; climate: Climate }
type Action = { type: 'tick'; days: number } | { type: 'touch'; tool: Tool; x: number; y: number } | { type: 'climate'; change: Partial<Climate> } | { type: 'fresh'; seed: number };

const STEP = 100;
const TOOLS: [Tool, string][] = [['rabbit', '토끼'], ['fox', '여우'], ['remove', '치우기']];

function reduce(w: World, action: Action): World {
  switch (action.type) {
    case 'tick': return { ...w, state: runEco(w.state, w.climate, action.days) };
    case 'touch': return { ...w, state: action.tool === 'remove' ? removeAt(w.state, action.x, action.y) : release(w.state, action.tool, action.x, action.y, action.tool === 'rabbit' ? 5 : 2) };
    case 'climate': return { ...w, climate: { ...w.climate, ...action.change } };
    // What was brought about stays when the land starts over.
    case 'fresh': return { climate: START_CLIMATE, state: { ...newEcoState(action.seed), reached: w.state.reached, log: w.state.log.map(l => ({ ...l, at: l.at - w.state.time })) } };
  }
}

/** Land to look after. There is nothing to answer: who lives, starves and changes follows from what is let loose. */
export function EcoLab({ scope }: { scope: LabScope }) {
  const [{ state, climate }, dispatch] = useReducer(reduce, undefined, (): World => ({ state: newEcoState(), climate: START_CLIMATE }));
  const [speed, setSpeed] = useState(1);
  const [tool, setTool] = useState<Tool>('rabbit');

  useEffect(() => {
    if (speed === 0) return;
    const timer = window.setInterval(() => dispatch({ type: 'tick', days: 0.1 * speed }), STEP);
    return () => window.clearInterval(timer);
  }, [speed]);

  const rabbits = count(state, 'rabbit'), foxes = count(state, 'fox');
  const untouched = state.nextId === 1;
  const last = state.log[0];
  const news = last && state.time - last.at < 12 ? last.text : trend(state);

  return (
    <LabFrame scope={scope} sim={ECO_SIM} goals={ECO_GOALS} state={state} news={untouched ? '' : news}
      summary="풀, 토끼, 여우가 사는 땅을 돌보며 먹이 사슬과 환경이 동물의 수와 모습을 어떻게 바꾸는지 확인했다."
      held={id => (id === 'balance' && state.together >= 1 ? `${Math.floor(state.together)}/${BALANCE_DAYS}일` : '')}
      speeds={[5, '5배 빠르게']} speed={speed} onSpeed={setSpeed} onFresh={() => dispatch({ type: 'fresh', seed: Math.floor(Math.random() * 1e6) + 1 })}
      about="세대를 지켜볼 수 있게 줄인 모형이에요. 실제 동물은 훨씬 오래 살고, 털색이 바뀌는 데도 훨씬 많은 세대가 걸려요."
      scene={<>
        <EcoLand state={state} step={STEP} onTouch={(x, y) => dispatch({ type: 'touch', tool, x, y })} />
        {untouched && <Invite>땅을 눌러 토끼를 풀어 보세요.</Invite>}
      </>}
      side={<>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="땅을 누르면">
          {TOOLS.map(([id, name]) => <button key={id} aria-pressed={tool === id} onClick={() => setTool(id)} className={`${toggle(tool === id)} !px-2 !text-center`}>{name}</button>)}
        </div>
        <div className="mt-6 flex gap-6">
          <Knob label="비" value={climate.rain} text={climate.rain < 10 ? '가뭄' : climate.rain < 35 ? '적게' : climate.rain < 70 ? '알맞게' : '많이'} range={{ min: 0, max: 100, step: 5 }} onChange={rain => dispatch({ type: 'climate', change: { rain } })} />
          <Knob label="기온" value={climate.temp} text={`${climate.temp}°C`} range={{ min: -10, max: 40, step: 1 }} onChange={temp => dispatch({ type: 'climate', change: { temp } })} />
        </div>
        <div className="mt-6 space-y-2">
          <Strip name="여우" value={`${foxes}`} points={state.history.map(p => p.foxes)} color="#e2662c" />
          <Strip name="토끼" value={`${rabbits}`} points={state.history.map(p => p.rabbits)} color="#d9cbb8" />
          <Strip name="풀" value={`${Math.round(grassShare(state) * 100)}%`} points={state.history.map(p => p.grass)} color="#4f9e4a" />
        </div>
      </>}
      details={<>
        <h2 className="mb-3 text-white/70">토끼 무리의 털색</h2>
        <div className="relative h-3 rounded-full" style={{ background: 'linear-gradient(90deg, rgb(150 104 66), rgb(250 250 252))' }}>{rabbits > 0 && <span className="absolute -bottom-1 -top-1 w-1 rounded bg-hologram-cyan outline-2 outline-black" style={{ left: `${meanCoat(state) * 100}%` }} />}</div>
        <p className="mt-2 text-sm text-white/50">{rabbits > 0 ? '선은 지금 무리의 평균이에요. 새끼는 부모와 조금씩 달라요.' : '토끼가 없어요.'}</p>
      </>} />
  );
}
