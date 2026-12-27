import { useEffect, useReducer, useState } from 'react';
import { BALANCE_DAYS, count, ECO_GOALS, ECO_SIM, grassShare, meanCoat, newEcoState, release, removeAt, runEco, START_CLIMATE, trend, type Climate, type EcoState } from '../../utils/simEco';
import { EcoLand } from './EcoLand';
import { EventList, GoalLine, GoalList, KeepNote } from './Goals';
import { quiet, toggle } from './lab';
import { Knob } from './Knob';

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

/** One count over time. Each has its own scale, so the shapes can be compared and the numbers read. */
function Strip({ name, value, points, color }: { name: string; value: string; points: number[]; color: string }) {
  const top = Math.max(1e-6, ...points) * 1.1;
  const x = (i: number) => 100 - (points.length - 1 - i) * (100 / 120);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${(30 - (28 * p) / top).toFixed(1)}`).join(' ');
  return (
    <div className="flex items-center gap-4">
      <p className="w-20 shrink-0 text-sm text-white/65">{name}<span className="block text-lg tabular-nums leading-6 text-white">{value}</span></p>
      <svg viewBox="0 0 100 31" preserveAspectRatio="none" className="h-12 min-w-0 flex-1 border-b border-white/15" aria-hidden="true">
        <path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

/** Land to look after. There is nothing to answer: who lives, starves and changes follows from what is let loose. */
export function EcoLab({ scope }: { scope: { moonId: string; recordId?: string } }) {
  const [{ state, climate }, dispatch] = useReducer(reduce, undefined, (): World => ({ state: newEcoState(), climate: START_CLIMATE }));
  const [speed, setSpeed] = useState<0 | 1 | 5>(1);
  const [tool, setTool] = useState<Tool>('rabbit');
  const [details, setDetails] = useState(false);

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
    <main className="custom-scrollbar w-full flex-1 overflow-y-auto px-10 pb-8 pt-5">
      <div className="mx-auto max-w-[76rem]">
        <div className="grid grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-8">
          <section className="relative self-start">
            <EcoLand state={state} step={STEP} onTouch={(x, y) => dispatch({ type: 'touch', tool, x, y })} />
            {untouched && <p className="pointer-events-none absolute inset-0 m-auto h-fit w-fit rounded-xl bg-black/65 px-5 py-3">땅을 눌러 토끼를 풀어 보세요.</p>}
          </section>
          <section>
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
            <p className="mt-5 min-h-14 leading-7 text-white/85" aria-live="polite">{untouched ? '' : news}</p>
          </section>
        </div>

        <div className="mt-5 flex items-center justify-between gap-6 text-sm">
          <GoalLine goals={ECO_GOALS} reached={state.reached} held={id => (id === 'balance' && state.together >= 1 ? `${Math.floor(state.together)}/${BALANCE_DAYS}일` : '')} />
          <div className="flex shrink-0 gap-1">
            <button onClick={() => setSpeed(speed === 0 ? 1 : 0)} aria-pressed={speed === 0} className={quiet}>{speed === 0 ? '계속하기' : '멈추기'}</button>
            <button onClick={() => setSpeed(speed === 5 ? 1 : 5)} aria-pressed={speed === 5} className={`${quiet} ${speed === 5 ? '!text-hologram-cyan' : ''}`}>5배 빠르게</button>
            <button onClick={() => dispatch({ type: 'fresh', seed: Math.floor(Math.random() * 1e6) + 1 })} className={quiet}>새 땅</button>
            <button onClick={() => setDetails(d => !d)} aria-expanded={details} className={quiet}>{details ? '접기' : `자세히${state.reached.length ? ` · 해낸 일 ${state.reached.length}` : ''}`}</button>
          </div>
        </div>

        {details && (
          <div className="mt-8 grid grid-cols-2 gap-10 border-t border-white/10 pt-6">
            <section>
              <h2 className="mb-3 text-white/70">토끼 무리의 털색</h2>
              <div className="relative h-3 rounded-full" style={{ background: 'linear-gradient(90deg, rgb(150 104 66), rgb(250 250 252))' }}>{rabbits > 0 && <span className="absolute -bottom-1 -top-1 w-1 rounded bg-hologram-cyan outline-2 outline-black" style={{ left: `${meanCoat(state) * 100}%` }} />}</div>
              <p className="mt-2 text-sm text-white/60">{rabbits > 0 ? '선은 지금 무리의 평균이에요. 새끼는 부모와 조금씩 달라요.' : '토끼가 없어요.'}</p>
              <EventList log={state.log} />
            </section>
            <section>
              <GoalList goals={ECO_GOALS} reached={state.reached} />
              <KeepNote scope={scope} report={{ sim: ECO_SIM, summary: '풀, 토끼, 여우가 사는 땅을 돌보며 먹이 사슬과 환경이 동물의 수와 모습을 어떻게 바꾸는지 확인했다.', goals: ECO_GOALS, reached: state.reached, log: state.log }} />
              <p className="mt-5 text-xs leading-5 text-white/45">세대를 지켜볼 수 있게 줄인 모형이에요. 실제 동물은 훨씬 오래 살고, 털색이 바뀌는 데도 훨씬 많은 세대가 걸려요.</p>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
