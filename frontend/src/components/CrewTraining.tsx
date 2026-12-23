import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { CREW_NAME, pointsKey, rankOf, reviewScore, type CrewLesson, type CrewResult } from '../utils/crew';

const readPoints = (profileId: string | null) => {
  if (!profileId) return 0;
  try { return Number(localStorage.getItem(pointsKey(profileId))) || 0; } catch { return 0; }
};

const VERDICT: Record<string, { text: string; tone: string }> = {
  good: { text: '정확히 고침', tone: 'text-emerald-300' },
  partly: { text: '거의 맞음', tone: 'text-amber-200' },
  no: { text: '고친 내용이 달라요', tone: 'text-rose-300' },
  unknown: { text: '판정하지 못함', tone: 'text-white/55' },
};

/** The training robot: a small hologram ring with a visor face. */
const Rookie = ({ mood }: { mood: 'talk' | 'happy' | 'sad' }) => (
  <svg viewBox="0 0 64 64" className="h-14 w-14 shrink-0" aria-hidden="true">
    <circle cx="32" cy="32" r="29" fill="none" stroke="rgba(var(--accent-rgb),0.55)" strokeWidth="2" />
    <circle cx="32" cy="30" r="17" fill="rgba(var(--accent-rgb),0.12)" stroke="rgba(var(--accent-rgb),0.8)" strokeWidth="1.5" />
    <rect x="20" y="24" width="24" height="9" rx="4.5" fill="rgba(var(--accent-rgb),0.35)" />
    <circle cx="27" cy="28.5" r="1.8" fill="white" /><circle cx="37" cy="28.5" r="1.8" fill="white" />
    {mood === 'happy' && <path d="M26 38 Q32 43 38 38" stroke="white" strokeWidth="1.6" fill="none" strokeLinecap="round" />}
    {mood === 'sad' && <path d="M26 41 Q32 37 38 41" stroke="white" strokeWidth="1.6" fill="none" strokeLinecap="round" />}
    {mood === 'talk' && <ellipse cx="32" cy="39" rx="3.2" ry="2" fill="white" />}
    <path d="M14 56 Q32 46 50 56" stroke="rgba(var(--accent-rgb),0.6)" strokeWidth="2" fill="none" />
  </svg>
);

function Training({ scope, onClose }: { scope: { moonId: string; recordId?: string }; onClose: () => void }) {
  const profileId = useAppStore(s => s.profileId);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  const [lesson, setLesson] = useState<CrewLesson | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [marks, setMarks] = useState<Record<number, string>>({});
  const [grading, setGrading] = useState(false);
  const [result, setResult] = useState<CrewResult | null>(null);
  const [points, setPoints] = useState(() => readPoints(profileId));
  const [earned, setEarned] = useState(0);
  const [round, setRound] = useState(0);
  const [saveFailed, setSaveFailed] = useState(false);
  const [recordId, setRecordId] = useState(scope.recordId);
  const started = useRef(0);

  useEffect(() => {
    let alive = true;
    started.current = Date.now();
    fetch(`${API_BASE}/crew/lesson`, {
      method: 'POST', headers: profileHeaders(profileId, true),
      body: JSON.stringify(recordId ? { recordId } : { moonId: scope.moonId }),
    })
      .then(res => readApiResponse<CrewLesson>(res, '훈련 로봇이 출력을 준비하지 못했어요.'))
      .then(data => { if (alive) { setLesson(data); setError(null); } })
      .catch(cause => { if (alive) setError(requestErrorMessage(cause, '훈련 로봇과 연결하지 못했어요. 백엔드와 AI 연결을 확인해 주세요.')); });
    return () => { alive = false; };
  }, [profileId, scope.moonId, recordId, round]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !grading) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, grading]);

  const toggle = (i: number) => {
    if (result) return;
    setMarks(m => { const next = { ...m }; if (i in next) delete next[i]; else next[i] = ''; return next; });
  };

  const submit = useCallback(async () => {
    if (!lesson || grading) return;
    setGrading(true);
    try {
      const res = await fetch(`${API_BASE}/crew/grade`, {
        method: 'POST', headers: profileHeaders(profileId, true),
        body: JSON.stringify({ lessonId: lesson.lessonId, marks: Object.entries(marks).map(([index, fix]) => ({ index: Number(index), fix })) }),
      });
      const graded = await readApiResponse<CrewResult>(res, '교정 결과를 확인하지 못했어요.');
      setResult(graded);
      setEarned(graded.points);
      const total = readPoints(profileId) + graded.points;
      try { if (profileId) localStorage.setItem(pointsKey(profileId), String(total)); } catch { /* not kept */ }
      setPoints(total);
      window.dispatchEvent(new Event('pkps:progress'));
      // The note's review schedule and weak spots, and today's study history.
      const headers = profileHeaders(profileId, true);
      const saves = await Promise.allSettled([
        fetch(`${API_BASE}/practice/outcomes`, { method: 'POST', headers, body: JSON.stringify({ outcomes: [{ kind: 'record', id: graded.recordId, correct: graded.passed }] }) }),
        fetch(`${API_BASE}/practice/record-result`, { method: 'POST', headers, body: JSON.stringify({ recordId: graded.recordId, score: reviewScore(graded) }) }),
        fetch(`${API_BASE}/practice/session`, { method: 'POST', headers, body: JSON.stringify({ total: graded.errors, correct: graded.caught, seconds: Math.min(86_400, Math.round((Date.now() - started.current) / 1000)) }) }),
      ]);
      setSaveFailed(saves.some(r => r.status === 'rejected' || !r.value.ok));
      void fetchRecords(); void fetchStudyStats();
    } catch (cause) {
      setError(requestErrorMessage(cause, '교정 결과를 확인하지 못했어요.'));
    } finally {
      setGrading(false);
    }
  }, [lesson, grading, marks, profileId, fetchRecords, fetchStudyStats]);

  const again = (sameRecord: boolean) => {
    setLesson(null); setResult(null); setMarks({}); setError(null); setEarned(0);
    setRecordId(sameRecord ? lesson?.recordId : undefined);
    setRound(r => r + 1);
  };

  const rank = rankOf(points);
  const before = rankOf(points - earned);
  const marked = Object.keys(marks).length;
  const mood = result ? (result.passed ? 'happy' : 'sad') : 'talk';

  return (
    <div className="fixed inset-0 z-[720] flex items-center justify-center bg-black/75 backdrop-blur-sm p-6" onClick={() => !grading && onClose()}>
      <div className="custom-scrollbar max-h-[90vh] w-[min(52rem,96vw)] overflow-y-auto rounded-3xl border border-white/10 bg-[#070b16]/95 p-8 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-4">
          <Rookie mood={mood} />
          <div className="min-w-0">
            <p className="text-sm tracking-widest text-hologram-cyan/80">훈련 로봇 교정</p>
            <h2 className="mt-0.5 text-2xl text-white">{CREW_NAME} · {rank.name}</h2>
            <p className="text-sm text-white/55">{rank.next ? `${rank.next.name} 업데이트까지 ${rank.next.left}점` : '최신 버전이에요'} · 교정 점수 {points}점</p>
          </div>
        </div>

        {!lesson && !error && (
          <p className="mt-8 animate-pulse text-white/70">{CREW_NAME}가 기록을 학습하고 있어요…</p>
        )}
        {error && !result && (
          <div className="mt-8 rounded-2xl border border-rose-400/30 bg-rose-500/[0.06] p-5 text-rose-100">
            {error}
            <div className="mt-4 flex gap-3">
              <button onClick={() => again(true)} className="rounded-lg bg-white/10 px-4 py-2 text-sm hover:bg-white/15">다시 시도</button>
              <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-white/70 hover:text-white">닫기</button>
            </div>
          </div>
        )}

        {lesson && (
          <>
            <div className="mt-7 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
              <p className="text-white/85">
                "학습 데이터 <span className="text-white">{lesson.title}</span> 입력 완료. 학습한 내용을 출력합니다. 오작동이 있으면 교정해 주세요."
              </p>
              {!result && (
                <p className="mt-2 text-sm text-white/55">
                  오작동 문장이 {lesson.errors}개 숨어 있어요. 오작동 문장을 눌러 표시하고, 바르게 고쳐 적어 주세요. 맞는 문장을 오작동이라고 하면 감점이에요.
                </p>
              )}
            </div>

            <ol className="mt-5 space-y-3">
              {lesson.sentences.map((text, i) => {
                const on = i in marks;
                const r = result?.sentences[i];
                const border = r
                  ? r.wrong ? (r.marked ? 'border-emerald-400/50 bg-emerald-400/[0.05]' : 'border-rose-400/50 bg-rose-400/[0.05]')
                    : r.marked ? 'border-amber-300/40 bg-amber-300/[0.04]' : 'border-white/[0.07]'
                  : on ? 'border-rose-300/60 bg-rose-300/[0.06]' : 'border-white/[0.08] hover:border-white/25';
                return (
                  <li key={i} className={`rounded-2xl border p-4 transition-colors ${border}`}>
                    <button onClick={() => toggle(i)} disabled={!!result || grading} className="flex w-full items-start gap-3 text-left">
                      <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs ${on ? 'border-rose-300 bg-rose-300/20 text-white' : 'border-white/25 text-white/55'}`}>{i + 1}</span>
                      <span className={`text-lg leading-8 ${on && !r ? 'text-white line-through decoration-rose-300/70' : 'text-white/90'}`}>{text}</span>
                    </button>
                    {on && !result && (
                      <input
                        autoFocus value={marks[i]} maxLength={400} disabled={grading}
                        onChange={e => setMarks(m => ({ ...m, [i]: e.target.value }))}
                        placeholder="바르게 고친 문장"
                        className="mt-3 w-full rounded-xl border border-white/12 bg-black/30 px-4 py-2.5 text-white placeholder:text-white/30 focus:border-hologram-cyan/60 focus:outline-none"
                      />
                    )}
                    {r && (r.wrong || r.marked) && (
                      <div className="mt-3 space-y-1.5 pl-9 text-sm leading-6">
                        {r.wrong && !r.marked && <p className="text-rose-200">놓친 오작동이에요.</p>}
                        {!r.wrong && r.marked && <p className="text-amber-100">이 문장은 맞는 설명이었어요.</p>}
                        {r.wrong && <p className="text-white/85"><span className="text-white/50">바른 문장 </span>{r.fix}</p>}
                        {r.wrong && r.why && <p className="text-white/65"><span className="text-white/45">왜 </span>{r.why}</p>}
                        {r.wrong && r.marked && (
                          <p>
                            <span className="text-white/50">내가 고친 것 </span><span className="text-white/80">{r.given || '(비어 있음)'}</span>
                            {r.verdict && <span className={`ml-2 ${VERDICT[r.verdict]?.tone ?? ''}`}>{VERDICT[r.verdict]?.text}</span>}
                          </p>
                        )}
                        {r.wrong && r.marked && r.comment && <p className="text-white/60">{r.comment}</p>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>

            {!result ? (
              <div className="mt-6 flex items-center justify-between gap-4">
                <span className="text-sm text-white/55">표시한 문장 {marked}개</span>
                <div className="flex gap-3">
                  <button onClick={onClose} disabled={grading} className="rounded-xl px-4 py-2.5 text-white/70 hover:text-white">그만하기</button>
                  <button onClick={() => void submit()} disabled={grading} className="rounded-xl bg-hologram-cyan/20 px-6 py-2.5 text-white hover:bg-hologram-cyan/30 disabled:opacity-50">
                    {grading ? '교정 결과 확인 중…' : '교정 끝내기'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                <p className="text-lg text-white">
                  {result.passed ? `"교정 완료. 오작동 없이 다시 학습했어요. 고마워요!"` : `"경고: 아직 오작동이 남아 있어요… 다시 점검이 필요해요."`}
                </p>
                <p className="mt-2 text-white/70">
                  오작동 {result.errors}개 중 {result.caught}개를 잡았어요{result.falseAlarms ? ` · 맞는 문장 ${result.falseAlarms}개를 오작동이라고 함` : ''} · +{earned}점
                </p>
                {rank.index > before.index && <p className="mt-2 text-hologram-cyan">{CREW_NAME}가 {rank.name} 버전으로 업데이트됐어요!</p>}
                {saveFailed
                  ? <p className="mt-2 text-sm text-rose-200">결과 일부를 저장하지 못했어요. 백엔드 연결을 확인해 주세요.</p>
                  : <p className="mt-2 text-sm text-white/50">결과는 이 기록의 복습 일정과 약점, 오늘의 학습 기록에 반영됐어요.</p>}
                {error && <p className="mt-2 text-sm text-rose-200">{error}</p>}
                <div className="mt-5 flex flex-wrap justify-end gap-3">
                  <button onClick={onClose} className="rounded-xl px-4 py-2.5 text-white/70 hover:text-white">닫기</button>
                  <button onClick={() => again(true)} className="rounded-xl border border-white/15 px-4 py-2.5 text-white/85 hover:bg-white/[0.06]">같은 기록 한 번 더</button>
                  <button onClick={() => again(false)} className="rounded-xl bg-hologram-cyan/20 px-5 py-2.5 hover:bg-hologram-cyan/30">이 위성의 다른 기록으로</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Training robot repair, opened from a moon or a note. */
export const CrewTraining = () => {
  const scope = useAppStore(s => s.crewScope);
  const closeCrew = useAppStore(s => s.closeCrew);
  if (!scope) return null;
  return createPortal(<Training key={`${scope.moonId}-${scope.recordId ?? ''}`} scope={scope} onClose={closeCrew} />, document.body);
};
