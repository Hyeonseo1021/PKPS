import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { countForBadges, dockingsKey } from '../utils/badges';
import { dockingPassed, dockingScore, shuffledOrder, type DockingMission } from '../utils/docking';
import { timeText } from '../utils/race';

/** The mother ship at the top of the docking column. */
const Mothership = () => (
  <svg viewBox="0 0 220 60" className="h-14 w-full" aria-hidden="true">
    <path d="M20 40 L50 14 L170 14 L200 40 L170 50 L50 50 Z" fill="rgba(var(--accent-rgb),0.12)" stroke="rgb(var(--accent-rgb))" strokeWidth="1.5" />
    <rect x="96" y="50" width="28" height="8" rx="2" fill="rgba(var(--accent-rgb),0.5)" />
    {[60, 85, 135, 160].map(x => <circle key={x} cx={x} cy="30" r="3" fill="white" fillOpacity="0.7" />)}
  </svg>
);

function Game({ scope, onClose }: { scope: { moonId: string; recordId?: string }; onClose: () => void }) {
  const profileId = useAppStore(s => s.profileId);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  const [mission, setMission] = useState<DockingMission | null>(null);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<number[]>([]);
  const [docked, setDocked] = useState(0);
  const [errors, setErrors] = useState(0);
  const [shake, setShake] = useState<number | null>(null);
  const [radio, setRadio] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [round, setRound] = useState(0);
  const [saveFailed, setSaveFailed] = useState(false);
  const started = useRef(0);
  const saved = useRef(false);
  const done = mission !== null && mission.steps.length > 0 && docked === mission.steps.length;

  useEffect(() => {
    let alive = true;
    fetch(`${API_BASE}/docking/mission`, {
      method: 'POST', headers: profileHeaders(profileId, true),
      body: JSON.stringify(scope.recordId ? { recordId: scope.recordId } : { moonId: scope.moonId }),
    })
      .then(res => readApiResponse<DockingMission>(res, '도킹 관제사가 단계를 찾지 못했어요.'))
      .then(data => {
        if (!alive) return;
        setMission(data);
        setOrder(shuffledOrder(data.steps.length));
        setDocked(0); setErrors(0); setRadio(''); setElapsed(0);
        started.current = Date.now();
        saved.current = false;
      })
      .catch(cause => { if (alive) setError(requestErrorMessage(cause, '도킹 관제사와 연결하지 못했어요. 백엔드와 AI 연결을 확인해 주세요.')); });
    return () => { alive = false; };
  }, [profileId, scope.moonId, scope.recordId, round]);

  useEffect(() => {
    if (!mission || done || mission.steps.length === 0) return;
    const id = window.setInterval(() => setElapsed(Math.round((Date.now() - started.current) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [mission, done]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Results go to the note's review schedule, the weak spots and today's study history, once.
  useEffect(() => {
    if (!done || !mission || saved.current) return;
    saved.current = true;
    const headers = profileHeaders(profileId, true);
    const n = mission.steps.length;
    void Promise.allSettled([
      fetch(`${API_BASE}/practice/outcomes`, { method: 'POST', headers, body: JSON.stringify({ outcomes: [{ kind: 'record', id: mission.recordId, correct: dockingPassed(errors) }] }) }),
      fetch(`${API_BASE}/practice/record-result`, { method: 'POST', headers, body: JSON.stringify({ recordId: mission.recordId, score: dockingScore(errors) }) }),
      fetch(`${API_BASE}/practice/session`, { method: 'POST', headers, body: JSON.stringify({ total: n, correct: Math.max(0, n - errors), seconds: Math.min(86_400, Math.round((Date.now() - started.current) / 1000)) }) }),
    ]).then(results => {
      setSaveFailed(results.some(r => r.status === 'rejected' || !r.value.ok));
      void fetchRecords(); void fetchStudyStats();
    });
    if (dockingPassed(errors) && profileId) countForBadges(dockingsKey(profileId));
  }, [done, mission, errors, profileId, fetchRecords, fetchStudyStats]);

  const pick = (step: number) => {
    if (!mission || done) return;
    if (step === docked) {
      setDocked(d => d + 1);
      setRadio(step === mission.steps.length - 1 ? '도킹 완료. 모든 모듈이 연결됐어요.' : `${step + 1}번 모듈 도킹 성공.`);
    } else {
      setErrors(e => e + 1);
      setShake(step);
      window.setTimeout(() => setShake(null), 380);
      setRadio('도킹 실패. 연결 각도가 맞지 않아요. 지금 붙일 차례가 아니에요.');
    }
  };

  const steps = mission?.steps ?? [];
  return (
    <div className="fixed inset-0 z-[720] flex flex-col bg-[#03050c] text-white">
      <header className="flex items-center justify-between px-10 pt-8">
        <div>
          <p className="text-sm tracking-widest text-hologram-cyan/80">도킹 작전</p>
          <h1 className="mt-1 text-2xl">{mission ? mission.process || mission.title : '관제탑 연결 중'}</h1>
          {mission && <p className="text-sm text-white/50">{mission.title}</p>}
        </div>
        <div className="flex items-center gap-6">
          {mission && steps.length > 0 && <span className="text-sm tabular-nums text-white/60">{timeText(elapsed)} · 실패 {errors}번</span>}
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-white/70 hover:bg-white/[0.06] hover:text-white">닫기</button>
        </div>
      </header>

      {!mission && !error && <p className="m-auto animate-pulse text-white/65">관제사가 기록에서 도킹 순서를 찾고 있어요…</p>}
      {error && (
        <div className="m-auto max-w-md rounded-2xl border border-rose-400/30 bg-rose-500/[0.06] p-6 text-rose-100">
          {error}
          <div className="mt-4 flex gap-3"><button onClick={() => { setError(''); setRound(r => r + 1); }} className="rounded-lg bg-white/10 px-4 py-2 text-sm">다시 시도</button></div>
        </div>
      )}
      {mission && steps.length === 0 && (
        <div className="m-auto max-w-lg text-center">
          <p className="text-xl">이 기록에는 순서가 있는 과정이 없어요.</p>
          <p className="mt-2 text-white/60">절차, 계산 순서, 원인에서 결과로 이어지는 흐름이 담긴 기록에서 도킹 작전을 할 수 있어요.</p>
          <button onClick={onClose} className="mt-6 rounded-xl bg-white/10 px-5 py-2.5 hover:bg-white/15">닫기</button>
        </div>
      )}

      {mission && steps.length > 0 && (
        <main className="mx-auto grid w-full max-w-[72rem] flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-12 overflow-y-auto px-10 pb-10 pt-8">
          <section>
            <Mothership />
            <ol className="mt-1 space-y-2">
              {steps.map((text, i) => (
                <li key={i} className="flex items-stretch gap-3">
                  <span className="flex w-1 flex-col items-center"><span className={`w-px flex-1 ${i < docked ? 'bg-hologram-cyan/70' : 'bg-white/10'}`} /></span>
                  <div className={`flex-1 rounded-xl border px-4 py-3 transition-colors ${i < docked ? 'border-hologram-cyan/50 bg-hologram-cyan/[0.08]' : i === docked && !done ? 'border-dashed border-white/35' : 'border-dashed border-white/10'}`}>
                    <span className="mr-2 text-xs text-white/45">{i + 1}</span>
                    {i < docked ? <span className="text-white/90">{text}</span> : <span className="text-white/30">{i === docked ? '다음 도킹 자리' : '빈 자리'}</span>}
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section>
            {!done ? (
              <>
                <p className="text-white/65">다음에 연결할 모듈을 고르세요. 순서대로 붙여야 해요.</p>
                <ul className="mt-4 space-y-3">
                  {order.filter(step => step >= docked).map(step => (
                    <li key={step}>
                      <button onClick={() => pick(step)} className={`w-full rounded-2xl border border-white/15 bg-white/[0.04] px-5 py-4 text-left text-lg leading-7 text-white/90 transition-colors hover:border-hologram-cyan/60 hover:bg-hologram-cyan/[0.06] ${shake === step ? 'defense-miss' : ''}`}>
                        {steps[step]}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
                <p className="text-2xl">{errors === 0 ? '완벽한 도킹!' : dockingPassed(errors) ? '도킹 성공' : '도킹은 했지만 흔들렸어요'}</p>
                <p className="mt-2 text-white/70">{steps.length}단계 · 실패 {errors}번 · {timeText(elapsed)}</p>
                <p className="mt-3 text-sm text-white/50">{dockingPassed(errors) ? '이 기록의 복습 일정에 좋은 결과로 반영했어요.' : '순서가 헷갈린 기록이라 약점 목록에 올렸어요.'}</p>
                {saveFailed && <p className="mt-1 text-sm text-rose-200">결과 일부를 저장하지 못했어요. 백엔드 연결을 확인해 주세요.</p>}
                <div className="mt-6 flex flex-wrap gap-3">
                  <button onClick={() => { setMission(null); setRound(r => r + 1); }} className="rounded-xl border border-white/15 px-4 py-2.5 text-white/85 hover:bg-white/[0.06]">다시 도킹</button>
                  <button onClick={onClose} className="rounded-xl bg-hologram-cyan/20 px-5 py-2.5 hover:bg-hologram-cyan/30">닫기</button>
                </div>
              </div>
            )}
            {radio && <p className="mt-5 text-sm text-hologram-cyan/90">{radio}</p>}
          </section>
        </main>
      )}
    </div>
  );
}

/** Docking, opened from a moon or a note. */
export const DockingGame = () => {
  const scope = useAppStore(s => s.dockingScope);
  const close = useAppStore(s => s.closeDocking);
  if (!scope) return null;
  return createPortal(<Game key={`${scope.moonId}-${scope.recordId ?? ''}`} scope={scope} onClose={close} />, document.body);
};
