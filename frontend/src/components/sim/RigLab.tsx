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

/** A PC to put together, switch on, push and look into. There is nothing to answer: whatever is done has its effect. */
export function RigLab({ scope }: { scope: { moonId: string; recordId?: string } }) {
  const [machine, dispatch] = useReducer(reduce, undefined, (): Machine => ({ rig: START_RIG, controls: START_CONTROLS, state: newRigState() }));
  const [speed, setSpeed] = useState<1 | 5>(1);
  const [open, setOpen] = useState<RigPart | null>(null);
  const [view, setView] = useState<'case' | 'os'>('case');
  const { rig, controls, state } = machine;
  const off = state.power === 'off';

  useEffect(() => {
    const timer = window.setInterval(() => dispatch({ type: 'tick', seconds: 0.1 * speed }), 100);
    return () => window.clearInterval(timer);
  }, [speed]);

  const toggle = (on: boolean) => `rounded-xl border px-3 py-2 text-left text-sm transition-colors ${on ? 'border-hologram-cyan bg-hologram-cyan/15' : 'border-white/15 bg-white/[0.03] hover:border-white/40'}`;

  return (
    <main className="custom-scrollbar grid w-full flex-1 grid-cols-[14.5rem_minmax(0,1fr)_16rem] gap-6 overflow-y-auto px-10 pb-6 pt-4">
      <section>
        <button onClick={() => dispatch({ type: 'power' })} className={`w-full rounded-xl py-2.5 ${off ? 'bg-hologram-cyan text-black hover:bg-white' : 'border border-white/25 hover:bg-white/[0.06]'}`}>{off ? '전원 켜기' : '전원 끄기'}</button>
        <h2 className="mt-4 flex items-baseline justify-between text-sm text-white/70">부품 {!off && <span className="text-white/50">끄면 바꿀 수 있어요</span>}</h2>
        <ul className="mt-2 divide-y divide-white/[0.07] rounded-xl border border-white/12">
          {PARTS.map(part => {
            const now = part.options.find(o => o.key === String(rig[part.id]))!;
            const shown = open === part.id && off;
            const id = part.id;
            const out = isRemovable(id) && rig.out.includes(id);
            const misfit = isRemovable(id) ? MISFITS[id] : undefined;
            const fit = (change: Partial<Rig>) => { dispatch({ type: 'rig', change: { ...change, out: rig.out.filter(p => p !== id) } }); setOpen(null); };
            return (
              <li key={part.id}>
                <button onClick={() => setOpen(shown ? null : part.id)} disabled={off === false} aria-expanded={shown} className="flex w-full justify-between px-3 py-1.5 text-sm enabled:hover:bg-white/[0.05]"><span className="text-white/60">{part.label}</span><span className={out ? 'text-warning' : off ? '' : 'text-white/70'}>{out ? '빼 둠' : now.name}</span></button>
                {shown && (
                  <div className="space-y-1 px-2 pb-2">
                    {part.options.map(o => (
                      <button key={o.key} onClick={() => fit(o.change)} aria-pressed={o === now && !out} className={`flex w-full justify-between ${toggle(o === now && !out)} !py-1.5`}><span>{o.name}</span><span className="text-white/55">{o.note}</span></button>
                    ))}
                    {misfit && isRemovable(id) && <button onClick={() => dispatch({ type: 'misfit', part: id })} className={`flex w-full justify-between ${toggle(false)} !py-1.5`}><span>{misfit.name}</span><span className="text-white/55">{misfit.note}</span></button>}
                    {id === 'memory' && MEMORY[rig.memory].sticks === 2 && !out && <button onClick={() => dispatch({ type: 'rig', change: { sameChannel: !rig.sameChannel } })} className="w-full rounded-xl px-3 py-1.5 text-left text-sm text-white/70 hover:bg-white/[0.06]">{rig.sameChannel ? 'A2와 B2에 나눠 끼우기' : 'A1과 A2에 몰아 끼우기'}</button>}
                    {isRemovable(id) && !out && <button onClick={() => { dispatch({ type: 'out', part: id }); setOpen(null); }} className="w-full rounded-xl px-3 py-1.5 text-left text-sm text-white/70 hover:bg-white/[0.06]">빼 두기</button>}
                  </div>
                )}
              </li>
            );
          })}
          <li><label className={`flex justify-between px-3 py-1.5 text-sm ${off ? 'cursor-pointer' : 'opacity-70'}`}><span className="text-white/60">서멀 그리스</span><span>{rig.paste ? '발랐음 ' : '안 바름 '}<input type="checkbox" checked={rig.paste} disabled={!off} onChange={e => dispatch({ type: 'rig', change: { paste: e.target.checked } })} className="ml-1 accent-[var(--accent)]" /></span></label></li>
        </ul>
        <h2 className="mt-4 text-sm text-white/70">무슨 일이 있었나</h2>
        <ol className="custom-scrollbar mt-2 max-h-60 space-y-2 overflow-y-auto text-sm leading-5" aria-live="polite">
          {state.log.length === 0 && <li className="text-white/50">전원을 켜 보세요.</li>}
          {state.log.map((line, i) => <li key={`${line.at}-${line.id}`} className={i ? 'text-white/55' : line.id.startsWith('halt') || line.id.startsWith('no-') ? 'text-danger' : 'text-white/90'}>{line.text}</li>)}
        </ol>
        <p className="mt-4 text-xs leading-5 text-white/45">실제 부품의 일반적인 값에 맞춘 단순한 모형이에요. 특정 제품의 수치는 아니에요. 운영체제 안은 눈으로 볼 수 있게 크게, 느리게 보여 줘요. 실제로는 페이지 하나가 보통 4 KB이고 코어의 차례는 훨씬 빨리 바뀌어요.</p>
      </section>

      <section>
        <div className="mb-3 flex gap-1" role="tablist" aria-label="보는 곳">
          {([['case', '케이스 안'], ['os', '운영체제 안']] as const).map(([id, name]) => <button key={id} role="tab" aria-selected={view === id} onClick={() => setView(id)} className={`rounded-lg px-4 py-1.5 text-sm ${view === id ? 'bg-white/[0.12] text-white' : 'text-white/60 hover:text-white'}`}>{name}</button>)}
        </div>
        {view === 'case'
          ? <RigCase rig={rig} controls={controls} state={state} onPick={part => { if (off) setOpen(part); else if (state.power === 'on' && (part === 'cpu' || part === 'memory')) setView('os'); }} />
          : <OsView rig={rig} controls={controls} state={state} onChange={change => dispatch({ type: 'controls', change })} />}
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-5">
          <div>
            <RigMonitor rig={rig} controls={controls} state={state} />
            <p className="mt-2 min-h-10 text-sm leading-5 text-white/70">{state.limit && state.power === 'on' ? LIMITS[state.limit] : ''}</p>
          </div>
          <div>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(APPS) as AppId[]).map(app => (
                <button key={app} title={APPS[app].note} aria-pressed={controls.apps.includes(app)} onClick={() => dispatch({ type: 'app', app })} className={toggle(controls.apps.includes(app))}>{APPS[app].name}<span className="block text-xs text-white/55">{APPS[app].gb} GB</span></button>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button aria-pressed={controls.fourK} onClick={() => dispatch({ type: 'controls', change: { fourK: !controls.fourK } })} className={toggle(controls.fourK)}>게임 화질: {controls.fourK ? '4K' : 'FHD'}</button>
              <button aria-pressed={controls.cpuFanStuck} onClick={() => dispatch({ type: 'controls', change: { cpuFanStuck: !controls.cpuFanStuck } })} className={toggle(controls.cpuFanStuck)}>{controls.cpuFanStuck ? 'CPU 팬 놓아주기' : 'CPU 팬 붙잡기'}</button>
            </div>
            <div className="mt-4 flex gap-5">
              <Knob label="팬 속도" value={controls.fan} text={`${controls.fan}%`} range={{ min: 0, max: 100, step: 5 }} onChange={fan => dispatch({ type: 'controls', change: { fan } })} />
              <Knob label="방 온도" value={controls.room} text={`${controls.room}°C`} range={{ min: 15, max: 40, step: 1 }} onChange={room => dispatch({ type: 'controls', change: { room } })} />
            </div>
          </div>
        </div>
      </section>

      <section>
        <div className="mb-3 flex justify-between text-sm"><span className="text-white/70">지금 상태</span>
          <button onClick={() => setSpeed(speed === 1 ? 5 : 1)} aria-pressed={speed === 5} className={`rounded-lg border px-2.5 py-0.5 ${speed === 5 ? 'border-hologram-cyan text-hologram-cyan' : 'border-white/20 text-white/70'}`}>5배 빠르게</button>
        </div>
        <RigReadings rig={rig} state={state} />
        <h2 className="mt-4 text-sm text-white/70">해 볼 만한 일 {state.reached.length}/{GOALS.length}</h2>
        <ul className="mb-3 mt-2 space-y-1.5">
          {GOALS.map(goal => {
            const done = state.reached.includes(goal.id);
            const held = state.held[goal.id] ?? 0;
            return (
              <li key={goal.id} title={done ? undefined : goal.hint} className={`text-sm leading-5 ${done ? 'text-white' : 'text-white/60'}`}>
                <span className={done ? 'text-success' : 'text-white/40'}>{done ? '✓' : '○'}</span> {goal.title}{!done && held > 0 && <span className="text-hologram-cyan"> {Math.floor(held)}초</span>}
              </li>
            );
          })}
        </ul>
        <KeepNote scope={scope} machine={machine} />
      </section>
    </main>
  );
}
