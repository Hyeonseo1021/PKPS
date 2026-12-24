import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { object } from '../utils/focusVoyage';
import { sessionOf, VERDICT, type RepairCall as Call, type RepairResult } from '../utils/repair';

/** A warning light: blinks while the trouble is open, steady green once fixed. */
const Beacon = ({ state }: { state: 'open' | 'fixed' | 'failed' }) => (
  <span className="relative flex h-3 w-3 shrink-0">
    {state === 'open' && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400/70" />}
    <span className={`relative inline-flex h-3 w-3 rounded-full ${state === 'fixed' ? 'bg-emerald-400' : state === 'failed' ? 'bg-amber-300' : 'bg-rose-400'}`} />
  </span>
);

function Repair({ scope, onClose }: { scope: { moonId: string; recordId?: string }; onClose: () => void }) {
  const profileId = useAppStore(s => s.profileId);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  const [call, setCall] = useState<Call | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  const [hinted, setHinted] = useState(false);
  const [grading, setGrading] = useState(false);
  const [result, setResult] = useState<RepairResult | null>(null);
  const [given, setGiven] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [recordId, setRecordId] = useState(scope.recordId);
  const started = useRef(0);

  useEffect(() => {
    let alive = true;
    started.current = Date.now();
    fetch(`${API_BASE}/repair/call`, {
      method: 'POST', headers: profileHeaders(profileId, true),
      body: JSON.stringify(recordId ? { recordId } : { moonId: scope.moonId }),
    })
      .then(res => readApiResponse<Call>(res, '정비 관제실이 고장 신고를 준비하지 못했어요.'))
      .then(data => { if (alive) { setCall(data); setError(null); } })
      .catch(cause => { if (alive) setError(requestErrorMessage(cause, '정비 관제실과 연결하지 못했어요. 백엔드와 AI 연결을 확인해 주세요.')); });
    return () => { alive = false; };
  }, [profileId, scope.moonId, recordId, round]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !grading) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, grading]);

  const submit = useCallback(async (text: string) => {
    if (!call || grading || result) return;
    setGrading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/repair/grade`, {
        method: 'POST', headers: profileHeaders(profileId, true),
        body: JSON.stringify({ callId: call.callId, answer: text, hinted }),
      });
      const graded = await readApiResponse<RepairResult>(res, '정비 감독관이 채점하지 못했어요.');
      setGiven(text);
      setResult(graded);
      // The server counted the repair on the profile.
      if (graded.passed) void useAppStore.getState().fetchAchievements();
      window.dispatchEvent(new Event('pkps:progress'));
      const headers = profileHeaders(profileId, true);
      const saves = await Promise.allSettled([
        fetch(`${API_BASE}/practice/outcomes`, { method: 'POST', headers, body: JSON.stringify({ outcomes: [{ kind: 'record', id: graded.recordId, correct: graded.passed }] }) }),
        fetch(`${API_BASE}/practice/record-result`, { method: 'POST', headers, body: JSON.stringify({ recordId: graded.recordId, score: graded.score }) }),
        fetch(`${API_BASE}/practice/session`, { method: 'POST', headers, body: JSON.stringify(sessionOf(graded, (Date.now() - started.current) / 1000)) }),
      ]);
      setSaveFailed(saves.some(r => r.status === 'rejected' || !r.value.ok));
      void fetchRecords(); void fetchStudyStats();
    } catch (cause) {
      setError(requestErrorMessage(cause, '정비 감독관이 채점하지 못했어요. 잠시 뒤 다시 보내 주세요.'));
    } finally {
      setGrading(false);
    }
  }, [call, grading, result, hinted, profileId, fetchRecords, fetchStudyStats]);

  const again = (sameRecord: boolean) => {
    setCall(null); setResult(null); setAnswer(''); setGiven(''); setHinted(false); setError(null); setSaveFailed(false);
    setRecordId(sameRecord ? call?.recordId : scope.recordId);
    setRound(r => r + 1);
  };

  const verdict = result ? VERDICT[result.verdict] : null;
  const beacon = !result ? 'open' : result.verdict === 'good' ? 'fixed' : result.verdict === 'partly' ? 'failed' : 'open';

  return (
    <div className="fixed inset-0 z-[720] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm" onClick={() => !grading && onClose()}>
      <div className="custom-scrollbar max-h-[90vh] w-[min(52rem,96vw)] overflow-y-auto rounded-3xl border border-white/10 bg-[#070b16]/95 p-8 text-white shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm tracking-widest text-hologram-cyan/80">긴급 고장 신고</p>
            <h2 className="mt-1 text-3xl">{call ? call.title : '정비 관제실 연결 중'}</h2>
            {call && <p className="mt-1 text-white/55">{call.moon} · 이 기록의 내용으로 고칠 수 있는 고장이에요</p>}
          </div>
          <button onClick={onClose} disabled={grading} className="shrink-0 rounded-xl px-4 py-2 text-white/70 hover:text-white disabled:opacity-40">닫기</button>
        </div>

        {!call && !error && <p className="mt-10 animate-pulse text-white/65">우주선 곳곳의 계기판을 살피는 중이에요…</p>}
        {error && !call && (
          <div className="mt-8 rounded-2xl border border-rose-400/30 bg-rose-500/[0.06] p-6 text-rose-100">
            {error}
            <div className="mt-4"><button onClick={() => { setError(null); setRound(r => r + 1); }} className="rounded-xl bg-white/10 px-4 py-2 text-sm hover:bg-white/15">다시 시도</button></div>
          </div>
        )}

        {call && (
          <>
            <section className="mt-6 rounded-2xl border border-rose-300/20 bg-rose-400/[0.05] p-5">
              <h3 className="mb-3 flex items-center gap-2.5 text-sm font-medium tracking-wide text-rose-200"><Beacon state={beacon} />신고 내용</h3>
              <p className="text-lg leading-8 text-white/90">{call.report}</p>
              <p className="mt-4 text-lg font-medium leading-8 text-white">{call.ask}</p>
            </section>

            {!result && (
              <section className="mt-5">
                <textarea
                  value={answer}
                  onChange={e => setAnswer(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && answer.trim()) void submit(answer); }}
                  placeholder="무엇이 원인이고 어떻게 고칠지 짧게 써 주세요. 왜 그런지도 함께 쓰면 좋아요."
                  rows={4}
                  disabled={grading}
                  autoFocus
                  className="w-full resize-y rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4 text-lg leading-8 text-white placeholder:text-white/35 focus:border-hologram-cyan/50 focus:outline-none"
                />
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  {hinted
                    ? <p className="text-sm text-white/70">힌트: <span className="text-hologram-cyan">{object(call.concept || '기록의 핵심 개념')}</span> 떠올려 보세요</p>
                    : <button onClick={() => setHinted(true)} disabled={grading} className="text-sm text-white/60 underline underline-offset-4 hover:text-white">힌트 보기 (쓰이는 개념)</button>}
                  <span className="flex-1" />
                  <button onClick={() => void submit('')} disabled={grading} className="rounded-xl px-4 py-2.5 text-white/65 hover:text-white disabled:opacity-40">모르겠어요</button>
                  <button onClick={() => void submit(answer)} disabled={grading || !answer.trim()} className="rounded-xl bg-hologram-cyan px-5 py-2.5 font-medium text-black hover:bg-white disabled:opacity-30">
                    {grading ? '감독관이 확인하는 중…' : '해결책 보내기'}
                  </button>
                </div>
                {error && <p role="alert" className="mt-3 text-sm text-rose-200">{error}</p>}
                <p className="mt-2 text-xs text-white/40">Ctrl+Enter로 보내기{hinted ? ' · 힌트를 봐서 맞혀도 복습 점수가 한 단계 낮아요' : ''}</p>
              </section>
            )}

            {result && verdict && (
              <section className="mt-5 space-y-4">
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                  <p className={`text-2xl ${verdict.tone}`}>{verdict.title}</p>
                  {result.reason && <p className="mt-2 text-white/80">{result.reason}</p>}
                  <p className="mt-3 text-sm text-white/50">{verdict.note}</p>
                  {saveFailed && <p className="mt-1 text-sm text-rose-200">결과 일부를 저장하지 못했어요. 백엔드 연결을 확인해 주세요.</p>}
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                    <h3 className="mb-2 text-sm font-medium tracking-wide text-hologram-cyan">모범 해결책</h3>
                    <p className="leading-7 text-white/90">{result.answer}</p>
                    {result.why && <p className="mt-3 text-sm leading-6 text-white/55">기록과의 연결: {result.why}</p>}
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                    <h3 className="mb-2 text-sm font-medium tracking-wide text-hologram-cyan">내 해결책</h3>
                    <p className="whitespace-pre-wrap leading-7 text-white/80">{given.trim() || '(모르겠어요)'}</p>
                    {result.concept && <p className="mt-3 text-sm text-white/55">쓰인 개념: {result.concept}</p>}
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-3">
                  {!scope.recordId && <button onClick={() => again(true)} className="rounded-xl border border-white/15 px-4 py-2.5 text-white/85 hover:bg-white/[0.06]">같은 기록으로 한 번 더</button>}
                  <button onClick={() => again(false)} className="rounded-xl bg-hologram-cyan px-5 py-2.5 font-medium text-black hover:bg-white">새 고장 신고 받기</button>
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Emergency repair call, opened from a moon or a note. */
export const RepairCall = () => {
  const scope = useAppStore(s => s.repairScope);
  const close = useAppStore(s => s.closeRepair);
  if (!scope) return null;
  return createPortal(<Repair key={`${scope.moonId}-${scope.recordId ?? ''}`} scope={scope} onClose={close} />, document.body);
};
