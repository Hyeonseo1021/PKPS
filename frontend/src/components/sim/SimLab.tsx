import { Activity, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore, type KnowledgeRecord } from '../../store/appStore';
import { API_BASE, profileHeaders } from '../../utils/api';
import { readApiResponse, requestErrorMessage } from '../../utils/apiError';
import { timeText } from '../../utils/race';
import { noteForSim, simIdOf, simNote, simResult } from '../../utils/sim';
import { simulationById, type Simulation } from '../../utils/simCatalog';
import { simulationFromNote, type NoteSimulationReply } from '../../utils/simNote';
import { RIG_SIM } from '../../utils/simRig';
import { isMemo } from '../../utils/records';
import { CHANCE_SIM } from '../../utils/simChance';
import { ECO_SIM } from '../../utils/simEco';
import { EPIDEMIC_SIM } from '../../utils/simEpidemic';
import { GRID_SIM } from '../../utils/simGrid';
import { HISTORY_SIM } from '../../utils/simHistory';
import { MARKET_SIM } from '../../utils/simMarket';
import { MATTER_SIM } from '../../utils/simMatter';
import { MOTION_SIM } from '../../utils/simMotion';
import { NET_SIM } from '../../utils/simNet';
import { SPACE_SIM } from '../../utils/simSpace';
import { TOWN_SIM } from '../../utils/simTown';
import { ChanceLab } from './ChanceLab';
import { CircuitLab } from './CircuitLab';
import { EcoLab } from './EcoLab';
import { EpidemicLab } from './EpidemicLab';
import { FormulaLab } from './FormulaLab';
import { GridLab } from './GridLab';
import { HistoryLab } from './HistoryLab';
import type { LabAnswer } from './lab';
import type { LabScope } from './LabFrame';
import { MarketLab } from './MarketLab';
import { MatterLab } from './MatterLab';
import { MotionLab } from './MotionLab';
import { NetLab } from './NetLab';
import { PcBuildLab } from './PcBuildLab';
import { PlaceLab } from './PlaceLab';
import { RigLab } from './RigLab';
import { SpaceLab } from './SpaceLab';
import { TownLab } from './TownLab';

const plain = 'rounded-xl border border-white/15 px-4 py-2.5 text-white/90 hover:bg-white/[0.06]';
const primary = 'rounded-xl bg-hologram-cyan px-5 py-2.5 text-black hover:bg-white disabled:opacity-50';

function Result({ sim, scope, missed, seconds, onAgain, onList, onRemake }: {
  sim: Simulation; scope: { moonId: string; recordId?: string }; missed: string[]; seconds: number; onAgain: () => void; onList: () => void; onRemake?: () => void;
}) {
  const profileId = useAppStore(s => s.profileId);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  // Whether this moon already had a note of the simulation when the round ended.
  const [note] = useState(() => noteForSim(useAppStore.getState().knowledgeRecords, sim, scope.moonId, scope.recordId));
  // A simulation made from a note never makes another note, even if that one was deleted meanwhile.
  const [keep, setKeep] = useState<'no' | 'saving' | 'saved'>(note || sim.recordId ? 'saved' : 'no');
  const [error, setError] = useState('');
  const created = useRef<string | null>(null);
  const sent = useRef(false);
  const result = simResult(sim.missions.length, missed.length);

  const post = (path: string, body: unknown) => fetch(`${API_BASE}/${path}`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify(body) });
  /** The score goes to the note's review schedule and the weak spots. */
  const review = async (recordId: string) => {
    const replies = await Promise.all([
      post('practice/outcomes', { outcomes: [{ kind: 'record', id: recordId, correct: result.passed }] }),
      post('practice/record-result', { recordId, score: result.score }),
    ]);
    if (replies.some(r => !r.ok)) throw new Error('review');
  };

  // Once per round: today's study history, and the note if there is one already.
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void Promise.allSettled([
      post('practice/session', { total: result.total, correct: result.correct, seconds: Math.min(86_400, seconds) }).then(r => { if (!r.ok) throw new Error('session'); }),
      ...(note ? [review(note.id)] : []),
    ]).then(done => {
      if (done.some(d => d.status === 'rejected')) setError('결과 일부를 저장하지 못했어요. 백엔드 연결을 확인해 주세요.');
      void fetchRecords(); void fetchStudyStats();
    });
  });

  const keepNote = async () => {
    setKeep('saving'); setError('');
    try {
      // A retry after the note was made but its review wasn't must not make a second note.
      if (!created.current) {
        const res = await post('records/', simNote(sim, scope.moonId, missed, result.score));
        created.current = (await readApiResponse<KnowledgeRecord>(res, '기록을 저장하지 못했어요. 다시 시도해 주세요.')).id;
      }
      await review(created.current);
      setKeep('saved');
    } catch (cause) {
      setKeep('no');
      setError(requestErrorMessage(cause, '기록으로 남기지 못했어요. 백엔드 연결을 확인한 뒤 다시 눌러 주세요.'));
    }
    void fetchRecords();
  };

  const weak = sim.missions.filter(m => missed.includes(m.id));
  return (
    <main className="mx-auto mt-12 w-full max-w-3xl overflow-y-auto px-10 pb-10">
      <p className="text-3xl">{weak.length === 0 ? '모든 미션을 한 번에 해냈어요' : `${result.total}개 중 ${result.correct}개를 한 번에 맞혔어요`}</p>
      <p className="mt-2 text-white/70">{timeText(seconds)} 걸렸어요.</p>
      {weak.length > 0 && (
        <section className="mt-7">
          <h2 className="text-white/70">다시 볼 개념</h2>
          <ul className="mt-3 space-y-3">
            {weak.map(m => <li key={m.id} className="rounded-xl border border-white/10 bg-white/[0.04] px-5 py-4"><span className="block text-sm text-white/50">{m.title}</span>{m.concept}</li>)}
          </ul>
        </section>
      )}
      <p className="mt-7 text-white/70" role="status">
        {keep !== 'saved' ? '기록으로 남기면 이해도와 복습 일정에 반영돼요.'
          : error || (sim.recordId && !note) ? '' : result.passed ? '이 실험의 기록에 결과를 반영했어요.' : '이 실험의 기록에 결과를 반영하고 약점 목록에 올렸어요.'}
      </p>
      {error && <p className="mt-2 text-danger" role="alert">{error}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        {keep !== 'saved' && <button onClick={() => void keepNote()} disabled={keep === 'saving'} className={primary}>{keep === 'saving' ? '저장하는 중…' : '기록으로 남기기'}</button>}
        <button onClick={onAgain} className={plain}>다시 하기</button>
        {onRemake && <button onClick={onRemake} className={plain}>새 실험 만들기</button>}
        <button onClick={onList} className={plain}>다른 실험 고르기</button>
      </div>
    </main>
  );
}

function Run({ sim, scope, onAgain, onList, onRemake }: { sim: Simulation; scope: { moonId: string; recordId?: string }; onAgain: () => void; onList: () => void; onRemake?: () => void }) {
  const [index, setIndex] = useState(0);
  const [missed, setMissed] = useState<string[]>([]);
  const [answer, setAnswer] = useState<LabAnswer | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [started] = useState(() => Date.now());
  const nextButton = useRef<HTMLButtonElement>(null);
  const mission = sim.missions[index];
  const finished = answer?.finished ?? false;

  useEffect(() => { if (finished) nextButton.current?.focus(); }, [finished]);

  if (seconds !== null) return <Result sim={sim} scope={scope} missed={missed} seconds={seconds} onAgain={onAgain} onList={onList} onRemake={onRemake} />;

  const onAnswer = (given: LabAnswer) => {
    setAnswer(given);
    if (!given.ok) setMissed(m => (m.includes(mission.id) ? m : [...m, mission.id]));
  };
  const next = () => {
    if (index === sim.missions.length - 1) setSeconds(Math.round((Date.now() - started) / 1000));
    else { setIndex(i => i + 1); setAnswer(null); }
  };

  return (
    <main className="mx-auto grid w-full max-w-[78rem] flex-1 grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] gap-10 overflow-y-auto px-10 pb-8 pt-6">
      <section>
        {sim.kind === 'assemble' && <PcBuildLab mission={sim.missions[index]} finished={finished} onAnswer={onAnswer} />}
        {sim.kind === 'explore' && <CircuitLab key={mission.id} mission={sim.missions[index]} finished={finished} onAnswer={onAnswer} />}
        {sim.kind === 'formula' && <FormulaLab key={mission.id} formula={sim.formula} mission={sim.missions[index]} finished={finished} onAnswer={onAnswer} />}
        {sim.kind === 'place' && <PlaceLab sim={sim} mission={sim.missions[index]} finished={finished} onAnswer={onAnswer} />}
      </section>
      <section>
        <p className="text-sm text-white/50">미션 {index + 1} / {sim.missions.length}</p>
        <div className="mt-2 flex gap-1.5" aria-hidden="true">
          {sim.missions.map((m, i) => <span key={m.id} className={`h-1 flex-1 rounded-full ${i < index || (i === index && finished) ? (missed.includes(m.id) ? 'bg-warning' : 'bg-hologram-cyan') : 'bg-white/15'}`} />)}
        </div>
        <h2 className="mt-6 text-2xl">{mission.title}</h2>
        <p className="mt-3 text-lg leading-8 text-white/90">{mission.task}</p>
        <div aria-live="polite">
          {answer && <p className={`mt-6 rounded-xl border px-5 py-4 leading-7 ${answer.ok ? 'border-success/40 bg-success/[0.07]' : 'border-warning/45 bg-warning/[0.07]'}`}>{answer.message}</p>}
        </div>
        {finished && <button ref={nextButton} onClick={next} className={`mt-6 ${primary}`}>{index === sim.missions.length - 1 ? '결과 보기' : '다음 미션'}</button>}
        {sim.kind === 'place' && <p className="mt-8 text-sm leading-6 text-white/50">AI가 ‘{sim.subject}’ 기록을 읽고 만들었어요. 기록과 다른 내용이 있으면 새로 만들어 주세요. {onRemake && <button onClick={onRemake} className="text-white/70 underline underline-offset-4 hover:text-white">새로 만들기</button>}</p>}
      </section>
    </main>
  );
}

/** A simulation the AI makes from one of the learner's notes (or the one already made from it). */
function NoteRun({ recordId, scope, onList, onTitle }: { recordId: string; scope: { moonId: string }; onList: () => void; onTitle: (title: string) => void }) {
  const profileId = useAppStore(s => s.profileId);
  const [request, setRequest] = useState({ round: 0, fresh: false });
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'none' } | { kind: 'ready'; reply: NoteSimulationReply; sim: Simulation }>({ kind: 'loading' });
  const [round, setRound] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch(`${API_BASE}/simulations/from-record`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify({ recordId, fresh: request.fresh }) })
      .then(res => readApiResponse<NoteSimulationReply>(res, '실험을 만들지 못했어요.'))
      .then(reply => {
        if (!alive) return;
        const sim = simulationFromNote(reply);
        onTitle(sim?.title ?? reply.title);
        setState(sim ? { kind: 'ready', reply, sim } : { kind: 'none' });
      })
      .catch(cause => { if (alive) setState({ kind: 'error', message: requestErrorMessage(cause, '실험을 만들지 못했어요. 백엔드와 AI 연결을 확인해 주세요.') }); });
    return () => { alive = false; };
  }, [profileId, recordId, request, onTitle]);

  const make = (fresh: boolean) => { setState({ kind: 'loading' }); setRequest(r => ({ round: r.round + 1, fresh })); };
  // Again: the same parts in new places.
  const again = () => {
    if (state.kind !== 'ready') return;
    setState({ ...state, sim: simulationFromNote(state.reply) ?? state.sim });
    setRound(r => r + 1);
  };

  if (state.kind === 'loading') return <p className="m-auto animate-pulse text-white/70" role="status">기록을 읽고 실험을 만들고 있어요… 내 컴퓨터의 AI를 쓰면 1분쯤 걸려요.</p>;
  if (state.kind === 'ready') return <Run key={`${request.round}-${round}`} sim={state.sim} scope={scope} onAgain={again} onList={onList} onRemake={state.sim.kind === 'place' ? () => make(true) : undefined} />;
  return (
    <div className="m-auto max-w-lg text-center" role="alert">
      <p className="text-xl">{state.kind === 'error' ? state.message : '이 기록으로는 알맞은 실험을 만들지 못했어요.'}</p>
      {state.kind === 'none' && <p className="mt-3 leading-7 text-white/70">구성 요소가 네 가지 이상 설명돼 있거나 공식을 다루는 기록이면 실험을 만들 수 있어요.</p>}
      <div className="mt-6 flex justify-center gap-3">
        <button onClick={() => make(state.kind === 'none')} className={primary}>다시 시도</button>
        <button onClick={onList} className={plain}>다른 실험 고르기</button>
      </div>
    </div>
  );
}

/** The labs with nothing to answer, a few to each big field. */
const AREAS = [
  { title: '과학', line: '던지고, 잇고, 데워 보는 일', labs: [{ name: '힘과 운동', sim: MOTION_SIM, Lab: MotionLab }, { name: '전기', sim: GRID_SIM, Lab: GridLab }, { name: '물질', sim: MATTER_SIM, Lab: MatterLab }] },
  { title: '자연', line: '살아 있는 것들과 하늘의 움직임', labs: [{ name: '생태계', sim: ECO_SIM, Lab: EcoLab }, { name: '감염병', sim: EPIDEMIC_SIM, Lab: EpidemicLab }, { name: '우주', sim: SPACE_SIM, Lab: SpaceLab }] },
  { title: '컴퓨터', line: 'PC 안팎에서 일어나는 일', labs: [{ name: 'PC', sim: RIG_SIM, Lab: RigLab }, { name: '네트워크', sim: NET_SIM, Lab: NetLab }] },
  { title: '사회', line: '사람들이 모여 생기는 질서', labs: [{ name: '시장', sim: MARKET_SIM, Lab: MarketLab }] },
  { title: '역사', line: '땅과 기후가 바꾸는 사람들의 길', labs: [{ name: '문명', sim: HISTORY_SIM, Lab: HistoryLab }] },
  { title: '수학', line: '우연을 모으면 드러나는 규칙', labs: [{ name: '확률', sim: CHANCE_SIM, Lab: ChanceLab }] },
  { title: '영어', line: '영어로 말해야 일이 풀리는 곳', labs: [{ name: '영어 마을', sim: TOWN_SIM, Lab: TownLab }] },
];

/** The labs of one area. One that is left stands still and is found as it was. */
function Area({ area, simId, scope }: { area: (typeof AREAS)[number]; simId: string; scope: LabScope }) {
  const [visited, setVisited] = useState([simId]);
  if (!visited.includes(simId)) setVisited([...visited, simId]);
  return area.labs.filter(({ sim }) => visited.includes(sim.id)).map(({ sim, Lab }) => (
    <Activity key={sim.id} mode={sim.id === simId ? 'visible' : 'hidden'}><Lab scope={scope} /></Activity>
  ));
}

type Choice = { simId: string } | { noteId: string } | 'notes' | null;

const FROM_NOTES = '내 기록으로 만들기';

const FieldCard = ({ title, line, below, onPick }: { title: string; line: string; below: string; onPick: () => void }) => (
  <button onClick={onPick} className="flex h-full min-h-44 w-full flex-col rounded-2xl border border-white/10 bg-panel p-6 text-left transition-colors hover:border-hologram-cyan/60">
    <span className="text-2xl">{title}</span>
    <span className="mt-2 leading-6 text-white/70">{line}</span>
    <span className="mt-auto pt-4 text-sm text-white/50">{below}</span>
  </button>
);

/** How many notes are listed at first when they come from every moon. */
const FEW = 8;

function Lab({ scope, onClose }: { scope: { moonId?: string; recordId?: string; simId?: string }; onClose: () => void }) {
  const [choice, setChoice] = useState<Choice>(scope.simId ? { simId: scope.simId } : scope.recordId ? { noteId: scope.recordId } : null);
  const [round, setRound] = useState(0);
  const [noteTitle, setNoteTitle] = useState('');
  const records = useAppStore(s => s.knowledgeRecords);
  const planets = useAppStore(s => s.planets);
  const [allNotes, setAllNotes] = useState(false);
  const notes = records.filter(r => (!scope.moonId || r.moonId === scope.moonId) && !isMemo(r) && !simIdOf(r));
  // From the main screen the notes of every moon: the latest first, and where each one is.
  const listed = scope.moonId ? notes : [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, allNotes ? undefined : FEW);
  const moonName = (id: string) => planets.flatMap(p => p.moons).find(m => m.id === id)?.name;
  const sim = choice && choice !== 'notes' && 'simId' in choice ? simulationById(choice.simId) : null;
  const labId = choice && choice !== 'notes' && 'simId' in choice ? choice.simId : '';
  const area = AREAS.find(a => a.labs.some(l => l.sim.id === labId));
  const noteId = choice && choice !== 'notes' && 'noteId' in choice ? choice.noteId : null;
  const noteMoon = scope.moonId ?? records.find(r => r.id === noteId)?.moonId;
  const list = () => { setChoice(null); setNoteTitle(''); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label="시뮬레이션 실험실" className="space-backdrop fixed inset-0 z-[720] flex flex-col bg-base text-white">
      <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-6 px-10 pb-1 pt-6">
        <div className="flex min-w-0 items-center gap-2">
          {choice && <button onClick={list} aria-label="다른 분야 고르기" title="다른 분야 고르기" className="-ml-3 rounded-xl px-3 py-1.5 text-xl text-white/70 hover:bg-white/[0.06] hover:text-white">←</button>}
          <h1 className="truncate text-xl">{area ? area.title : sim ? sim.title : noteId ? noteTitle || FROM_NOTES : choice ? FROM_NOTES : '시뮬레이션 실험실'}</h1>
        </div>
        {area && area.labs.length > 1 ? (
          <nav aria-label={`${area.title} 실험실`} className="flex rounded-xl border border-white/10 p-1">
            {area.labs.map(({ name, sim: s }) => (
              <button key={s.id} aria-pressed={s.id === labId} title={s.goal} onClick={() => setChoice({ simId: s.id })} className={`rounded-lg px-5 py-1.5 transition-colors ${s.id === labId ? 'bg-white/[0.1] text-white' : 'text-white/70 hover:text-white'}`}>{name}</button>
            ))}
          </nav>
        ) : <span />}
        <button onClick={onClose} className="-mr-3 justify-self-end rounded-xl px-4 py-2 text-sm text-white/70 hover:bg-white/[0.06] hover:text-white">닫기</button>
      </header>
      {/* Mission rounds are opened from the note they left, so there is always a moon. */}
      {sim && scope.moonId && <Run key={`${sim.id}-${round}`} sim={sim} scope={{ ...scope, moonId: scope.moonId }} onAgain={() => setRound(r => r + 1)} onList={list} />}
      {noteId && noteMoon && <NoteRun key={noteId} recordId={noteId} scope={{ moonId: noteMoon }} onList={list} onTitle={setNoteTitle} />}
      {area && <Area key={area.title} area={area} simId={labId} scope={scope} />}
      {!choice && (
        <main className="custom-scrollbar flex w-full flex-1 overflow-y-auto px-10 py-6">
          <div className="m-auto w-full max-w-6xl">
            <h2 className="text-3xl">무엇을 해 볼까요?</h2>
            {/* The mission rounds (PC 조립, 전기 회로) live on in these labs; they still open from the notes they left. */}
            <ul className="mt-8 grid grid-cols-4 gap-4">
              {AREAS.map(a => <li key={a.title}><FieldCard title={a.title} line={a.line} below={a.labs.map(l => l.name).join(', ')} onPick={() => setChoice({ simId: a.labs[0].sim.id })} /></li>)}
              <li><FieldCard title="내 기록" line="내가 쓴 기록을 AI가 실험으로" below={`기록 ${notes.length}개`} onPick={() => setChoice('notes')} /></li>
            </ul>
          </div>
        </main>
      )}
      {choice === 'notes' && (
        <main className="custom-scrollbar mx-auto w-full max-w-4xl flex-1 overflow-y-auto px-10 py-10">
          <p className="text-white/70">{notes.length > 0 ? '기록을 고르면 AI가 읽고 알맞은 실험을 만들어 줘요.' : '기록을 남기면 그 내용으로 실험을 만들 수 있어요.'}</p>
          <ul className="mt-6 divide-y divide-white/10 border-y border-white/10">
            {listed.map(n => (
              <li key={n.id}><button onClick={() => setChoice({ noteId: n.id })} className="flex w-full items-baseline justify-between gap-6 px-3 py-4 text-left transition-colors hover:bg-white/[0.06]"><span className="truncate">{n.title}</span>{!scope.moonId && <span className="shrink-0 text-sm text-white/50">{moonName(n.moonId)}</span>}</button></li>
            ))}
          </ul>
          {listed.length < notes.length && <button onClick={() => setAllNotes(true)} className={`mt-5 ${plain}`}>기록 {notes.length - listed.length}개 더 보기</button>}
        </main>
      )}
    </div>
  );
}

/** The simulation lab, opened from the main screen, a moon or a note. */
export const SimLab = () => {
  const scope = useAppStore(s => s.simScope);
  const close = useAppStore(s => s.closeSim);
  if (!scope) return null;
  return createPortal(<Lab key={`${scope.moonId ?? ''}-${scope.recordId ?? ''}-${scope.simId ?? ''}`} scope={scope} onClose={close} />, document.body);
};
