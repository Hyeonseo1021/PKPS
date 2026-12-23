import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { alignmentMemoryKey, alignmentPairs, emptyMemory, remember, todaysAlignment, type AlignmentMemory, type AlignmentPair } from '../utils/alignment';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { and, object, subject } from '../utils/focusVoyage';

const today = () => new Date().toLocaleDateString('sv-SE');
const readMemory = (profileId: string): AlignmentMemory => {
  try { return { ...emptyMemory(), ...JSON.parse(localStorage.getItem(alignmentMemoryKey(profileId)) || '{}') }; } catch { return emptyMemory(); }
};
const saveMemory = (profileId: string, memory: AlignmentMemory) => {
  try { localStorage.setItem(alignmentMemoryKey(profileId), JSON.stringify(memory)); } catch { /* not kept */ }
};

interface Question { question: string; answer: string; hint: string; planets: [string, string]; bridge: string }

/** Two planets on one line, a beam through them. */
const Lineup = ({ names }: { names: [string, string] }) => (
  <svg viewBox="0 0 420 90" className="h-20 w-full" aria-hidden="true">
    <line x1="20" y1="45" x2="400" y2="45" stroke="rgba(var(--accent-rgb),0.5)" strokeWidth="1.5" strokeDasharray="4 5" />
    <circle cx="40" cy="45" r="10" fill="#fde68a" />
    <circle cx="170" cy="45" r="20" fill="rgba(147,197,253,0.25)" stroke="#93c5fd" strokeWidth="1.5" />
    <circle cx="300" cy="45" r="16" fill="rgba(196,181,253,0.25)" stroke="#c4b5fd" strokeWidth="1.5" />
    <text x="170" y="84" fill="white" fillOpacity="0.75" fontSize="12" textAnchor="middle">{names[0]}</text>
    <text x="300" y="84" fill="white" fillOpacity="0.75" fontSize="12" textAnchor="middle">{names[1]}</text>
  </svg>
);

function Observation({ pair, onClose }: { pair: AlignmentPair; onClose: () => void }) {
  const profileId = useAppStore(s => s.profileId);
  const planets = useAppStore(s => s.planets);
  const nameOf = (id: string) => planets.find(p => p.id === id)?.name ?? '행성';
  const [q, setQ] = useState<Question | null>(null);
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState('');
  const [hint, setHint] = useState(false);
  const [verdict, setVerdict] = useState<{ correct: boolean | null; reason: string; verdict?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch(`${API_BASE}/alignment/question`, {
      method: 'POST', headers: profileHeaders(profileId, true),
      body: JSON.stringify({ planetA: pair.planetA, planetB: pair.planetB, conceptA: pair.conceptA, conceptB: pair.conceptB, kind: pair.kind }),
    })
      .then(res => readApiResponse<Question>(res, '관측소가 질문을 보내지 못했어요.'))
      .then(data => { if (alive) setQ(data); })
      .catch(cause => { if (alive) setError(requestErrorMessage(cause, '관측소와 연결하지 못했어요. 백엔드와 AI 연결을 확인해 주세요.')); });
    return () => { alive = false; };
  }, [pair, profileId, round]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  const finish = (v: { correct: boolean | null; reason: string; verdict?: string }) => {
    setVerdict(v);
    void useAppStore.getState().countAchievement('alignments');
  };

  const check = async () => {
    if (!q || !answer.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/alignment/grade`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify({ question: q.question, expected: q.answer, given: answer.trim() }) });
      finish(await readApiResponse<{ correct: boolean; reason: string; verdict?: string }>(res, '채점하지 못했어요.'));
    } catch {
      finish({ correct: null, reason: '자동 채점을 못 했어요. 모범 답과 직접 비교해 보세요.' });
    } finally {
      setBusy(false);
    }
  };

  const names: [string, string] = q?.planets ?? [nameOf(pair.planetA), nameOf(pair.planetB)];
  return (
    <div className="fixed inset-0 z-[900] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm" onClick={() => !busy && onClose()}>
      <div className="custom-scrollbar max-h-[90vh] w-[min(44rem,96vw)] overflow-y-auto rounded-3xl border border-white/10 bg-[#070b16]/95 p-8 shadow-2xl" onClick={e => e.stopPropagation()}>
        <p className="text-sm tracking-widest text-hologram-cyan/80">행성 직렬</p>
        <h2 className="mt-1 text-2xl text-white">{names[0]} × {names[1]}</h2>
        <Lineup names={names} />
        <p className="text-sm text-white/55">
          {pair.conceptB
            ? `${and(pair.conceptA.name)} ${subject(pair.conceptB.name)} 두 과목을 잇고 있어요.`
            : `두 과목 모두 ${object(pair.conceptA.name)} 써요.`}
        </p>

        {!q && !error && <p className="mt-6 animate-pulse text-white/65">관측소가 두 행성을 잇는 질문을 고르고 있어요…</p>}
        {error && (
          <div className="mt-6 rounded-2xl border border-rose-400/30 bg-rose-500/[0.06] p-5 text-rose-100">
            {error}
            <div className="mt-3"><button onClick={() => { setError(''); setRound(r => r + 1); }} className="rounded-lg bg-white/10 px-4 py-2 text-sm">다시 시도</button></div>
          </div>
        )}

        {q && (
          <>
            <p className="mt-6 text-xl leading-9 text-white">{q.question}</p>
            {!verdict && (
              <>
                {q.hint && (hint
                  ? <p className="mt-3 text-sm text-amber-100/90">힌트: {q.hint}</p>
                  : <button onClick={() => setHint(true)} className="mt-3 text-sm text-white/50 hover:text-white">힌트 보기</button>)}
                <textarea autoFocus value={answer} rows={4} maxLength={2000} onChange={e => setAnswer(e.target.value)} placeholder="두 과목을 이어서 답해 보세요"
                  className="mt-4 w-full resize-none rounded-xl border border-white/12 bg-black/30 px-4 py-3 text-white placeholder:text-white/30 focus:border-hologram-cyan/60 focus:outline-none" />
                <div className="mt-4 flex justify-end gap-3">
                  <button onClick={() => finish({ correct: null, reason: '' })} disabled={busy} className="rounded-xl px-4 py-2.5 text-white/65 hover:text-white">모르겠어요</button>
                  <button onClick={() => void check()} disabled={busy || !answer.trim()} className="rounded-xl bg-hologram-cyan/20 px-6 py-2.5 text-white hover:bg-hologram-cyan/30 disabled:opacity-40">{busy ? '채점 중…' : '답하기'}</button>
                </div>
              </>
            )}
            {verdict && (
              <div className="mt-5 space-y-3">
                {verdict.correct !== null && <p className={verdict.correct ? 'text-emerald-300' : 'text-rose-200'}>{verdict.verdict === 'partly' ? '다리는 놓였어요. 조금만 더 단단히!' : verdict.correct ? '두 행성을 이었어요!' : '아직 다리가 덜 놓였어요.'} <span className="text-white/65">{verdict.reason}</span></p>}
                {verdict.correct === null && verdict.reason && <p className="text-white/60">{verdict.reason}</p>}
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                  <p className="text-sm text-white/50">모범 답</p>
                  <p className="mt-1 leading-7 text-white/90">{q.answer}</p>
                </div>
                <div className="flex justify-end gap-3">
                  <button onClick={() => { setQ(null); setVerdict(null); setAnswer(''); setHint(false); setRound(r => r + 1); }} className="rounded-xl border border-white/15 px-4 py-2.5 text-white/85 hover:bg-white/[0.06]">다른 질문</button>
                  <button onClick={onClose} className="rounded-xl bg-hologram-cyan/20 px-5 py-2.5 hover:bg-hologram-cyan/30">닫기</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Today's alignment notice (top of the space view) and the observation window. */
export const AlignmentLayer = () => {
  const profileId = useAppStore(s => s.profileId);
  const graph = useAppStore(s => s.conceptGraph);
  const planets = useAppStore(s => s.planets);
  const pair = useAppStore(s => s.alignmentPair);
  const openAlignment = useAppStore(s => s.openAlignment);
  const closeAlignment = useAppStore(s => s.closeAlignment);
  const covered = useAppStore(s => Boolean(s.selectedPlanetId || s.selectedMoonId || s.practiceScope || s.talkScope || s.constellationOpen || s.focusOpen || s.defensePlanetId || s.alienEncounterPlanetId));
  const [memory, setMemory] = useState<AlignmentMemory>(() => (profileId ? readMemory(profileId) : emptyMemory()));
  const pairs = useMemo(() => alignmentPairs(graph).filter(p => planets.some(x => x.id === p.planetA) && planets.some(x => x.id === p.planetB)), [graph, planets]);
  const todays = todaysAlignment(pairs, memory, today());
  const nameOf = (id: string) => planets.find(p => p.id === id)?.name ?? '';

  const mark = (p: AlignmentPair) => {
    if (!profileId) return;
    const next = remember(memory, p, today());
    saveMemory(profileId, next);
    setMemory(next);
  };

  return createPortal(
    <>
      {todays && !covered && !pair && (
        <div className="fixed left-1/2 top-36 z-[60] flex -translate-x-1/2 items-center gap-4 rounded-2xl border border-violet-300/30 bg-[#0b0f1c]/90 px-5 py-3 shadow-xl backdrop-blur">
          <span className="h-2 w-2 animate-pulse rounded-full bg-violet-300" />
          <span className="text-sm text-white/85">행성 직렬 · <span className="text-white">{nameOf(todays.planetA)} × {nameOf(todays.planetB)}</span>, 두 행성이 한 줄로 늘어섰어요</span>
          <button onClick={() => { mark(todays); openAlignment(todays); }} className="rounded-lg bg-violet-300/20 px-3 py-1.5 text-sm text-white hover:bg-violet-300/30">관측하기</button>
          <button onClick={() => mark(todays)} className="text-sm text-white/45 hover:text-white">다음에</button>
        </div>
      )}
      {pair && <Observation key={pair.key} pair={pair} onClose={closeAlignment} />}
    </>,
    document.body,
  );
};
