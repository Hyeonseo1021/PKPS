import { useEffect, useReducer, useState } from 'react';
import { useAppStore, type KnowledgeRecord } from '../../store/appStore';
import { API_BASE, profileHeaders } from '../../utils/api';
import { readApiResponse, requestErrorMessage } from '../../utils/apiError';
import { noteForSim, rigNote } from '../../utils/sim';
import {
  APPS, COOLERS, CPUS, DISKS, GOALS, GPUS, MEMORY, MISFITS, newRigState, pressPower, PSUS, RIG_SIM, run, START_CONTROLS, START_RIG, tryMisfit,
  type AppId, type Controls, type Removable, type Rig, type RigState,
} from '../../utils/simRig';
import { scoreFromResults } from '../../utils/practice';
import { Knob } from './Knob';
import { OsView } from './OsView';
import { RigCase, type RigPart } from './RigCase';
import { RigMonitor } from './RigMonitor';
import { RigReadings } from './RigReadings';

interface Machine { rig: Rig; controls: Controls; state: RigState }
type Action = { type: 'tick'; seconds: number } | { type: 'power' } | { type: 'rig'; change: Partial<Rig> } | { type: 'controls'; change: Partial<Controls> } | { type: 'app'; app: AppId } | { type: 'out'; part: Removable } | { type: 'misfit'; part: Removable };

function reduce(m: Machine, action: Action): Machine {
  switch (action.type) {
    case 'tick': return { ...m, state: run(m.state, m.rig, m.controls, action.seconds) };
    case 'power': return { ...m, state: pressPower(m.state) };
    // As in a real one, parts are only changed with the power off.
    case 'rig': return m.state.power === 'off' ? { ...m, rig: { ...m.rig, ...action.change } } : m;
    case 'out': return m.state.power === 'off' ? { ...m, rig: { ...m.rig, out: [...m.rig.out.filter(p => p !== action.part), action.part] } } : m;
    case 'misfit': return m.state.power === 'off' ? { ...m, state: tryMisfit(m.state, action.part) } : m;
    case 'controls': return { ...m, controls: { ...m.controls, ...action.change } };
    case 'app': {
      const apps = m.controls.apps.includes(action.app) ? m.controls.apps.filter(a => a !== action.app) : [...m.controls.apps, action.app];
      return { ...m, controls: { ...m.controls, apps } };
    }
  }
}

const LIMITS = {
  cpu: 'CPU가 화면을 준비하는 속도가 한계예요. 그래픽카드는 기다리고 있어요.',
  gpu: '그래픽카드가 화면을 그리는 속도가 한계예요. CPU는 여유가 있어요.',
  queue: '코어가 모자라 게임의 스레드가 차례를 기다려요.',
  memory: '메모리에 없는 페이지를 저장 장치에서 읽어 올 때까지 게임이 멈춰 기다려요.',
};

const REMOVABLE: RigPart[] = ['cpu', 'cooler', 'memory', 'disk', 'psu'];
const isRemovable = (part: RigPart): part is Removable => REMOVABLE.includes(part);

const PARTS: { id: RigPart; label: string; options: { key: string; name: string; note: string; change: Partial<Rig> }[] }[] = [
  { id: 'cpu', label: 'CPU', options: Object.entries(CPUS).map(([key, p]) => ({ key, ...p, change: { cpu: key as Rig['cpu'] } })) },
  { id: 'cooler', label: '쿨러', options: Object.entries(COOLERS).map(([key, p]) => ({ key, ...p, change: { cooler: key as Rig['cooler'] } })) },
  { id: 'memory', label: '메모리', options: Object.entries(MEMORY).map(([key, p]) => ({ key, ...p, change: { memory: key as Rig['memory'] } })) },
  { id: 'gpu', label: '그래픽', options: Object.entries(GPUS).map(([key, p]) => ({ key, ...p, change: { gpu: key as Rig['gpu'] } })) },
  { id: 'disk', label: '저장 장치', options: Object.entries(DISKS).map(([key, p]) => ({ key, ...p, change: { disk: key as Rig['disk'] } })) },
  { id: 'psu', label: '파워', options: Object.entries(PSUS).map(([key, p]) => ({ key, ...p, change: { psu: key as Rig['psu'] } })) },
  { id: 'caseFans', label: '케이스 팬', options: ([0, 1, 2, 3] as const).map(n => ({ key: String(n), name: n ? `${n}개` : '없음', note: '', change: { caseFans: n } })) },
];

/** Keeps what was brought about as a note, or adds the result to the note this moon already has. */
function KeepNote({ scope, machine }: { scope: { moonId: string; recordId?: string }; machine: Machine }) {
  const profileId = useAppStore(s => s.profileId);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  const [saved, setSaved] = useState<{ goals: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reached = machine.state.reached.length;
  if (reached === 0) return <p className="text-sm leading-6 text-white/55">하나라도 이루면 알게 된 것을 기록으로 남길 수 있어요.</p>;

  const post = (path: string, body: unknown) => fetch(`${API_BASE}/${path}`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify(body) });
  const keep = async () => {
    setBusy(true); setError('');
    try {
      const old = noteForSim(useAppStore.getState().knowledgeRecords, RIG_SIM, scope.moonId, scope.recordId);
      const id = old?.id ?? (await readApiResponse<KnowledgeRecord>(await post('records/', rigNote(machine.state.reached, machine.state.log, scope.moonId)), '기록을 저장하지 못했어요. 다시 시도해 주세요.')).id;
      // Listed at once, so that pressing again after a failure below adds to this note.
      await fetchRecords();
      const reviewed = await post('practice/record-result', { recordId: id, score: scoreFromResults(reached, GOALS.length) });
      if (!reviewed.ok) throw new Error('review');
      setSaved({ goals: reached, text: old ? '이 위성에 있던 컴퓨터 실험 기록에 결과를 더했어요.' : '기록으로 남겼어요.' });
    } catch (cause) {
      setError(requestErrorMessage(cause, '기록으로 남기지 못했어요. 백엔드 연결을 확인한 뒤 다시 눌러 주세요.'));
    }
    setBusy(false);
    void fetchRecords(); void fetchStudyStats();
  };

  return (
    <div>
      {saved?.goals === reached ? <p className="text-sm text-white/70" role="status">{saved.text}</p>
        : <button onClick={() => void keep()} disabled={busy} className="w-full rounded-xl border border-hologram-cyan/50 px-4 py-2 text-sm hover:bg-hologram-cyan/10 disabled:opacity-50">{busy ? '저장하는 중…' : `알게 된 것 ${reached}가지 기록하기`}</button>}
      {error && <p className="mt-2 text-sm text-rose-200" role="alert">{error}</p>}
    </div>
  );
}

const toggle = (on: boolean) => `rounded-xl border px-4 py-2.5 text-left transition-colors ${on ? 'border-hologram-cyan bg-hologram-cyan/15' : 'border-white/15 bg-white/[0.03] hover:border-white/40'}`;
const quiet = 'rounded-lg px-3 py-1.5 text-sm text-white/65 hover:bg-white/[0.06] hover:text-white';

/** With the power off: what can go in the place that was clicked in the case. */
function PartPicker({ id, rig, dispatch }: { id: RigPart; rig: Rig; dispatch: (action: Action) => void }) {
  const part = PARTS.find(p => p.id === id)!;
  const removable = isRemovable(id) ? id : null;
  const out = removable !== null && rig.out.includes(removable);
  const misfit = removable && MISFITS[removable];
  const row = (on: boolean) => `flex w-full justify-between ${toggle(on)}`;
  return (
    <div>
      <h2 className="text-lg">{part.label}</h2>
      <div className="mt-3 space-y-2">
        {part.options.map(o => {
          const on = o.key === String(rig[id]) && !out;
          return <button key={o.key} aria-pressed={on} onClick={() => dispatch({ type: 'rig', change: { ...o.change, out: rig.out.filter(p => p !== id) } })} className={row(on)}><span>{o.name}</span><span className="text-sm text-white/55">{o.note}</span></button>;
        })}
        {misfit && <button onClick={() => dispatch({ type: 'misfit', part: removable })} className={row(false)}><span>{misfit.name}</span><span className="text-sm text-white/55">{misfit.note}</span></button>}
      </div>
      <div className="mt-2 flex flex-wrap">
        {removable && !out && <button onClick={() => dispatch({ type: 'out', part: removable })} className={quiet}>빼 두기</button>}
        {id === 'memory' && MEMORY[rig.memory].sticks === 2 && !out && <button onClick={() => dispatch({ type: 'rig', change: { sameChannel: !rig.sameChannel } })} className={quiet}>{rig.sameChannel ? 'A2와 B2에 나눠 끼우기' : 'A1과 A2에 몰아 끼우기'}</button>}
        {id === 'cooler' && !out && <button onClick={() => dispatch({ type: 'rig', change: { paste: !rig.paste } })} className={quiet}>{rig.paste ? '서멀 그리스 닦아 내기' : '서멀 그리스 바르기'}</button>}
      </div>
    </div>
  );
}

/** Everything that is not needed at a glance. */
function Details({ scope, machine, dispatch }: { scope: { moonId: string; recordId?: string }; machine: Machine; dispatch: (action: Action) => void }) {
  const { rig, controls, state } = machine;
  return (
    <div className="mt-8 grid grid-cols-3 gap-10 border-t border-white/10 pt-6">
      <section>
        <h2 className="mb-3 text-white/70">측정값</h2>
        <RigReadings rig={rig} state={state} />
      </section>
      <section>
        <h2 className="mb-3 text-white/70">주변 환경</h2>
        <Knob label="팬 속도" value={controls.fan} text={`${controls.fan}%`} range={{ min: 0, max: 100, step: 5 }} onChange={fan => dispatch({ type: 'controls', change: { fan } })} />
        <div className="mt-3"><Knob label="방 온도" value={controls.room} text={`${controls.room}°C`} range={{ min: 15, max: 40, step: 1 }} onChange={room => dispatch({ type: 'controls', change: { room } })} /></div>
        <button aria-pressed={controls.cpuFanStuck} onClick={() => dispatch({ type: 'controls', change: { cpuFanStuck: !controls.cpuFanStuck } })} className={`mt-4 ${toggle(controls.cpuFanStuck)}`}>{controls.cpuFanStuck ? 'CPU 팬 놓아주기' : 'CPU 팬 붙잡기'}</button>
        <h2 className="mb-2 mt-7 text-white/70">있었던 일</h2>
        <ol className="custom-scrollbar max-h-44 space-y-1.5 overflow-y-auto text-sm leading-6 text-white/70">
          {state.log.length === 0 && <li>아직 없어요.</li>}
          {state.log.map(line => <li key={`${line.at}-${line.id}`}>{line.text}</li>)}
        </ol>
      </section>
      <section>
        <h2 className="mb-3 text-white/70">해 볼 만한 일 {state.reached.length}/{GOALS.length}</h2>
        <ul className="mb-4 space-y-2 text-sm leading-6">
          {GOALS.map(goal => {
            const done = state.reached.includes(goal.id);
            return <li key={goal.id} className={done ? '' : 'text-white/60'}><span className={done ? 'text-success' : 'text-white/40'}>{done ? '✓' : '○'}</span> {goal.title}</li>;
          })}
        </ul>
        <KeepNote scope={scope} machine={machine} />
        <p className="mt-5 text-xs leading-5 text-white/45">실제 부품의 일반적인 값에 맞춘 단순한 모형이에요. 운영체제 안은 볼 수 있게 크게, 느리게 보여 줘요. 실제로는 페이지 하나가 보통 4 KB이고 코어의 차례는 훨씬 빨리 바뀌어요.</p>
      </section>
    </div>
  );
}

/** A PC to put together, switch on, push and look into. There is nothing to answer: whatever is done has its effect.
 *  One scene, and beside it only what can be done right now: parts while it is off, programs while it is on. */
export function RigLab({ scope }: { scope: { moonId: string; recordId?: string } }) {
  const [machine, dispatch] = useReducer(reduce, undefined, (): Machine => ({ rig: START_RIG, controls: START_CONTROLS, state: newRigState() }));
  const [speed, setSpeed] = useState<1 | 5>(1);
  const [picked, setPicked] = useState<RigPart | null>(null);
  const [view, setView] = useState<'case' | 'os'>('case');
  const [details, setDetails] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const { rig, controls, state } = machine;
  const off = state.power === 'off';
  const on = state.power === 'on';

  useEffect(() => {
    const timer = window.setInterval(() => dispatch({ type: 'tick', seconds: 0.1 * speed }), 100);
    return () => window.clearInterval(timer);
  }, [speed]);

  const inside = on && view === 'os';
  const left = GOALS.filter(g => !state.reached.includes(g.id));
  const goal = left[skipped % Math.max(1, left.length)];
  const held = goal ? state.held[goal.id] ?? 0 : 0;
  const last = state.log[0];
  // What just happened stays up for a while; otherwise, what is holding the game back.
  const news = last && (off || !on || state.time - last.at < 8) ? last.text : on && state.limit ? LIMITS[state.limit] : '';

  return (
    <main className="custom-scrollbar w-full flex-1 overflow-y-auto px-10 pb-8 pt-5">
      <div className="mx-auto max-w-[76rem]">
        <div className="grid grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-8">
          <section>
            {inside
              ? <OsView rig={rig} controls={controls} state={state} onChange={change => dispatch({ type: 'controls', change })} />
              : <RigCase rig={rig} controls={controls} state={state} onPick={part => { if (off) setPicked(part); else if (on && (part === 'cpu' || part === 'memory')) setView('os'); }} />}
          </section>
          <section className="flex flex-col">
            <div className="flex gap-2">
              <button onClick={() => { setPicked(null); dispatch({ type: 'power' }); }} className={`flex-1 rounded-xl py-2.5 ${off ? 'bg-hologram-cyan text-black hover:bg-white' : 'border border-white/25 hover:bg-white/[0.06]'}`}>{off ? '전원 켜기' : '전원 끄기'}</button>
              {on && <button onClick={() => setView(inside ? 'case' : 'os')} className="flex-1 rounded-xl border border-hologram-cyan/50 py-2.5 hover:bg-hologram-cyan/10">{inside ? '케이스로 나가기' : '운영체제 안 보기'}</button>}
            </div>
            <div className="mt-5">
              {off && picked ? <PartPicker id={picked} rig={rig} dispatch={dispatch} /> : (
                <>
                  <RigMonitor rig={rig} controls={controls} state={state} />
                  {off && <p className="mt-4 text-white/65">그림에서 부품을 누르면 바꾸거나 뺄 수 있어요.</p>}
                  {on && (
                    <div className="mt-4 grid grid-cols-3 gap-2">
                      {(Object.keys(APPS) as AppId[]).map(app => <button key={app} title={APPS[app].note} aria-pressed={controls.apps.includes(app)} onClick={() => dispatch({ type: 'app', app })} className={`${toggle(controls.apps.includes(app))} !px-2 !text-center`}>{app === 'browser' ? '브라우저' : APPS[app].name}</button>)}
                    </div>
                  )}
                  {on && controls.apps.includes('game') && <button aria-pressed={controls.fourK} onClick={() => dispatch({ type: 'controls', change: { fourK: !controls.fourK } })} className={`mt-2 ${quiet}`}>게임 화질 {controls.fourK ? '4K' : 'FHD'}, {controls.fourK ? 'FHD로 낮추기' : '4K로 올리기'}</button>}
                </>
              )}
            </div>
            <p className="mt-4 min-h-14 leading-7 text-white/85" aria-live="polite">{news}</p>
          </section>
        </div>

        <div className="mt-5 flex items-center justify-between gap-6 text-sm">
          <p className="min-w-0 text-white/70">
            {goal ? <><span className="text-white/50">해 볼까요?</span> <span className="text-white">{goal.title}</span>{held > 0 && <span className="text-hologram-cyan"> {Math.floor(held)}초</span>} <button title={goal.hint} onClick={() => setSkipped(n => n + 1)} className={quiet}>다른 것</button></> : '해 볼 만한 일을 모두 해냈어요.'}
          </p>
          <div className="flex shrink-0 gap-1">
            {!off && <button onClick={() => setSpeed(speed === 1 ? 5 : 1)} aria-pressed={speed === 5} className={`${quiet} ${speed === 5 ? '!text-hologram-cyan' : ''}`}>5배 빠르게</button>}
            <button onClick={() => setDetails(d => !d)} aria-expanded={details} className={quiet}>{details ? '접기' : `자세히${state.reached.length ? ` · 해낸 일 ${state.reached.length}` : ''}`}</button>
          </div>
        </div>
        {details && <Details scope={scope} machine={machine} dispatch={dispatch} />}
      </div>
    </main>
  );
}
