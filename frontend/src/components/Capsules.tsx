import { useEffect, useState } from 'react';
import { useArmed } from '../utils/useArmed';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { agoText, ARRIVALS, arrivalText, groupCapsules, QUESTION_IDEAS, RATINGS, type Capsule, type CapsuleRating, type OpenedCapsule } from '../utils/capsules';

const shell = 'fixed inset-0 z-[730] flex items-center justify-center bg-black/75 backdrop-blur-sm p-6';
const card = 'custom-scrollbar max-h-[90vh] w-[min(46rem,96vw)] overflow-y-auto rounded-3xl border border-white/10 bg-[#070b16]/95 p-8 shadow-2xl';
const field = 'w-full rounded-xl border border-white/12 bg-black/30 px-4 py-3 text-white placeholder:text-white/30 focus:border-hologram-cyan/60 focus:outline-none';

const dateText = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`; };

/** A small capsule drawing: a pill with a ring, glowing when it has arrived. */
const Pod = ({ lit }: { lit?: boolean }) => (
  <svg viewBox="0 0 40 40" className="h-9 w-9 shrink-0" aria-hidden="true">
    <rect x="8" y="5" width="24" height="30" rx="12" fill={lit ? 'rgba(var(--accent-rgb),0.25)' : 'rgba(255,255,255,0.06)'} stroke={lit ? 'rgb(var(--accent-rgb))' : 'rgba(255,255,255,0.35)'} strokeWidth="1.5" />
    <line x1="8" y1="20" x2="32" y2="20" stroke={lit ? 'rgb(var(--accent-rgb))' : 'rgba(255,255,255,0.35)'} strokeWidth="1.5" />
    {lit && <circle cx="20" cy="13" r="2.5" fill="white" />}
  </svg>
);

/** Burying a capsule for one note. */
function Bury({ recordId, onClose }: { recordId: string; onClose: () => void }) {
  const profileId = useAppStore(s => s.profileId);
  const records = useAppStore(s => s.knowledgeRecords);
  const fetchCapsules = useAppStore(s => s.fetchCapsules);
  const record = records.find(r => r.id === recordId);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [days, setDays] = useState<number>(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Capsule | null>(null);

  const bury = async () => {
    if (!question.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const res = await fetch(`${API_BASE}/capsules/`, {
        method: 'POST', headers: profileHeaders(profileId, true),
        body: JSON.stringify({ recordId, question: question.trim(), answerThen: answer.trim(), days }),
      });
      setDone(await readApiResponse<Capsule>(res, '캡슐을 묻지 못했어요.'));
      void fetchCapsules();
    } catch (cause) {
      setError(requestErrorMessage(cause, '캡슐을 묻지 못했어요. 백엔드 연결을 확인해 주세요.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={shell} onClick={onClose}>
      <div className={card} onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-3"><Pod lit={Boolean(done)} /><div>
          <p className="text-sm tracking-wide text-hologram-cyan/80">시간 캡슐</p>
          <h2 className="text-2xl text-white">{record?.title ?? '기록'}</h2>
        </div></div>
        {done ? (
          <>
            <p className="mt-8 text-xl leading-9 text-white">캡슐을 묻었어요.</p>
            <p className="mt-2 text-white/70">{dateText(done.opensAt)}에 도착해요. 그때의 나에게 같은 질문이 날아가고, 오늘 적은 답은 그때까지 봉인돼요.</p>
            <div className="mt-8 flex justify-end"><button onClick={onClose} className="rounded-xl bg-hologram-cyan/20 px-6 py-2.5 text-white hover:bg-hologram-cyan/30">확인</button></div>
          </>
        ) : (
          <>
            <p className="mt-5 text-white/65">미래의 나에게 이 기록에 대한 질문을 하나 남겨요. 도착하면 그때의 내가 답하고, 오늘의 나와 비교해요.</p>
            <h3 className="mt-6 text-sm text-white/55">질문</h3>
            <input autoFocus value={question} maxLength={300} onChange={e => setQuestion(e.target.value)} placeholder="예: L1은 왜 가중치를 0으로 만들까?" className={`mt-2 ${field}`} />
            <div className="mt-2 flex flex-wrap gap-2">
              {QUESTION_IDEAS.map(q => (
                <button key={q} onClick={() => setQuestion(q)} className="rounded-full border border-white/12 px-3 py-1 text-xs text-white/60 hover:border-white/30 hover:text-white">{q}</button>
              ))}
            </div>
            <h3 className="mt-6 text-sm text-white/55">지금의 내 답 (선택, 도착할 때까지 봉인)</h3>
            <textarea value={answer} maxLength={2000} rows={4} onChange={e => setAnswer(e.target.value)} placeholder="지금 아는 만큼 적어 두면, 나중에 얼마나 자랐는지 보여요." className={`mt-2 resize-none ${field}`} />
            <h3 className="mt-6 text-sm text-white/55">도착</h3>
            <div className="mt-2 flex gap-2">
              {ARRIVALS.map(a => (
                <button key={a.days} onClick={() => setDays(a.days)} className={`rounded-xl border px-4 py-2 text-sm ${days === a.days ? 'border-hologram-cyan/70 bg-hologram-cyan/15 text-white' : 'border-white/12 text-white/75 hover:border-white/30'}`}>{a.label}</button>
              ))}
            </div>
            {error && <p className="mt-4 text-sm text-rose-200">{error}</p>}
            <div className="mt-8 flex justify-end gap-3">
              <button onClick={onClose} className="rounded-xl px-4 py-2.5 text-white/70 hover:text-white">취소</button>
              <button onClick={() => void bury()} disabled={!question.trim() || busy} className="rounded-xl bg-hologram-cyan/20 px-6 py-2.5 text-white hover:bg-hologram-cyan/30 disabled:opacity-40">{busy ? '묻는 중…' : '캡슐 묻기'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Opening one capsule: answer first, then see the old self beside the new one, then say how it went. */
function Opening({ capsule, onDone }: { capsule: Capsule; onDone: () => void }) {
  const profileId = useAppStore(s => s.profileId);
  const fetchCapsules = useAppStore(s => s.fetchCapsules);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const [answer, setAnswer] = useState('');
  const [opened, setOpened] = useState<OpenedCapsule | null>(null);
  const [rated, setRated] = useState<CapsuleRating | null>(capsule.rating);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now] = useState(() => Date.now());
  const alreadyOpen = Boolean(capsule.openedAt);

  const open = async (text: string) => {
    setBusy(true); setError('');
    try {
      const res = await fetch(`${API_BASE}/capsules/${capsule.id}/open`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify({ answerNow: text }) });
      setOpened(await readApiResponse<OpenedCapsule>(res, '캡슐을 열지 못했어요.'));
      void fetchCapsules();
    } catch (cause) {
      setError(requestErrorMessage(cause, '캡슐을 열지 못했어요.'));
    } finally {
      setBusy(false);
    }
  };

  // An opened capsule from the history: show it straight away.
  useEffect(() => {
    if (!alreadyOpen) return;
    let alive = true;
    fetch(`${API_BASE}/capsules/${capsule.id}/open`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify({ answerNow: '' }) })
      .then(res => readApiResponse<OpenedCapsule>(res, '캡슐을 열지 못했어요.'))
      .then(data => { if (alive) setOpened(data); })
      .catch(cause => { if (alive) setError(requestErrorMessage(cause, '캡슐을 열지 못했어요.')); });
    return () => { alive = false; };
  }, [alreadyOpen, capsule.id, profileId]);

  const rate = async (rating: CapsuleRating) => {
    setBusy(true); setError('');
    try {
      const res = await fetch(`${API_BASE}/capsules/${capsule.id}/rate`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify({ rating }) });
      await readApiResponse(res, '평가를 저장하지 못했어요.');
      setRated(rating);
      // Forgotten notes come back as weak spots; known-better ones are cleared.
      if (opened?.noteNow !== null && rating !== 'same') {
        await fetch(`${API_BASE}/practice/outcomes`, {
          method: 'POST', headers: profileHeaders(profileId, true),
          body: JSON.stringify({ outcomes: [{ kind: 'record', id: capsule.recordId, correct: rating === 'better' }] }),
        }).catch(() => undefined);
        void fetchRecords();
      }
      void fetchCapsules();
    } catch (cause) {
      setError(requestErrorMessage(cause, '평가를 저장하지 못했어요.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="text-sm text-white/55">{agoText(capsule.createdAt, now)}의 내가 보낸 질문 · {capsule.recordTitle}</p>
      <p className="mt-2 text-2xl leading-10 text-white">{capsule.question}</p>

      {!opened && !alreadyOpen && (
        <>
          <p className="mt-6 text-white/65">그때의 답을 보기 전에, 지금 아는 대로 답해 보세요.</p>
          <textarea autoFocus value={answer} rows={5} maxLength={2000} onChange={e => setAnswer(e.target.value)} placeholder="지금의 내 답" className={`mt-3 resize-none ${field}`} />
          {error && <p className="mt-3 text-sm text-rose-200">{error}</p>}
          <div className="mt-5 flex justify-end gap-3">
            <button onClick={onDone} className="rounded-xl px-4 py-2.5 text-white/70 hover:text-white">나중에</button>
            <button onClick={() => void open(answer)} disabled={busy} className="rounded-xl bg-hologram-cyan/20 px-6 py-2.5 text-white hover:bg-hologram-cyan/30 disabled:opacity-40">{busy ? '여는 중…' : '캡슐 열기'}</button>
          </div>
        </>
      )}

      {alreadyOpen && !opened && !error && <p className="mt-6 animate-pulse text-white/60">캡슐을 여는 중…</p>}
      {alreadyOpen && error && <p className="mt-6 text-sm text-rose-200">{error}</p>}

      {opened && (
        <>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
              <h3 className="text-sm text-white/55">그때의 나 · {dateText(opened.createdAt)}</h3>
              <p className="mt-2 whitespace-pre-wrap leading-7 text-white/90">{opened.answerThen || '(답을 적지 않았어요)'}</p>
              {opened.noteThen && <details className="mt-3 text-sm text-white/60"><summary className="cursor-pointer text-white/50">그때의 기록</summary><p className="mt-2 whitespace-pre-wrap leading-6">{opened.noteThen}</p></details>}
            </section>
            <section className="rounded-2xl border border-hologram-cyan/25 bg-hologram-cyan/[0.04] p-5">
              <h3 className="text-sm text-hologram-cyan/80">지금의 나</h3>
              <p className="mt-2 whitespace-pre-wrap leading-7 text-white/90">{opened.answerNow || '(답을 적지 않았어요)'}</p>
              {opened.noteNow === null
                ? <p className="mt-3 text-sm text-white/45">기록은 그 뒤에 지워졌어요.</p>
                : opened.noteNow && <details className="mt-3 text-sm text-white/60"><summary className="cursor-pointer text-white/50">지금의 기록</summary><p className="mt-2 whitespace-pre-wrap leading-6">{opened.noteNow}</p></details>}
            </section>
          </div>
          <p className="mt-6 text-white/75">비교해 보니 어때요?</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {RATINGS.map(r => (
              <button key={r.rating} onClick={() => void rate(r.rating)} disabled={busy}
                className={`rounded-xl border px-4 py-2 text-sm ${rated === r.rating ? 'border-hologram-cyan/70 bg-hologram-cyan/15 text-white' : 'border-white/12 text-white/80 hover:border-white/30'}`}>
                {r.label}
              </button>
            ))}
          </div>
          {rated && <p className="mt-3 text-sm text-white/55">{rated === 'forgot' ? '이 기록을 약점 목록에 올렸어요. 다시 다져 보세요.' : rated === 'better' ? '자란 만큼 기록에 반영했어요.' : '그대로 잘 붙잡고 있네요.'}</p>}
          {error && <p className="mt-3 text-sm text-rose-200">{error}</p>}
          <div className="mt-6 flex justify-end"><button onClick={onDone} className="rounded-xl bg-white/10 px-5 py-2.5 text-white hover:bg-white/15">보관함으로</button></div>
        </>
      )}
    </div>
  );
}

/** The capsule vault: arrived, waiting and opened capsules. */
function Vault({ onClose }: { onClose: () => void }) {
  const capsules = useAppStore(s => s.capsules);
  const fetchCapsules = useAppStore(s => s.fetchCapsules);
  const profileId = useAppStore(s => s.profileId);
  const [openId, setOpenId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState('');
  const { armed, press } = useArmed();
  const [now] = useState(() => Date.now());
  useEffect(() => { void fetchCapsules(); }, [fetchCapsules]);
  const { arrived, waiting, opened } = groupCapsules(capsules);
  const current = capsules.find(c => c.id === openId);

  const remove = async (id: string) => {
    setRemoveError('');
    try {
      const res = await fetch(`${API_BASE}/capsules/${id}`, { method: 'DELETE', headers: profileHeaders(profileId) });
      if (!res.ok) throw new Error();
    } catch {
      setRemoveError('캡슐을 버리지 못했어요. 백엔드 연결을 확인해 주세요.');
    }
    void fetchCapsules();
  };

  return (
    <div className={shell} onClick={onClose}>
      <div className={card} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3"><Pod lit={arrived.length > 0} /><h2 className="text-2xl text-white">시간 캡슐 보관함</h2></div>
          <button onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-white/65 hover:text-white">닫기</button>
        </div>

        {current ? (
          <div className="mt-6"><Opening key={current.id} capsule={current} onDone={() => setOpenId(null)} /></div>
        ) : (
          <>
            {capsules.length === 0 && <p className="mt-8 leading-7 text-white/65">아직 묻은 캡슐이 없어요. 기록 화면 오른쪽의 '시간 캡슐 묻기'로 미래의 나에게 질문을 남겨 보세요.</p>}
            {arrived.length > 0 && (
              <section className="mt-6">
                <h3 className="text-sm text-hologram-cyan">도착한 캡슐 {arrived.length}개</h3>
                <ul className="mt-2 space-y-2">
                  {arrived.map(c => (
                    <li key={c.id}>
                      <button onClick={() => setOpenId(c.id)} className="flex w-full items-center gap-3 rounded-2xl border border-hologram-cyan/30 bg-hologram-cyan/[0.05] p-4 text-left hover:border-hologram-cyan/60">
                        <Pod lit />
                        <span className="min-w-0 flex-1"><span className="block truncate text-white">{c.question}</span><span className="text-sm text-white/55">{c.recordTitle} · {agoText(c.createdAt, now)}에 묻음</span></span>
                        <span className="shrink-0 text-sm text-hologram-cyan">열기</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {waiting.length > 0 && (
              <section className="mt-6">
                <h3 className="text-sm text-white/55">기다리는 캡슐 {waiting.length}개</h3>
                {removeError && <p className="mt-1 text-sm text-rose-200">{removeError}</p>}
                <ul className="mt-2 space-y-2">
                  {waiting.map(c => (
                    <li key={c.id} className="flex items-center gap-3 rounded-2xl border border-white/[0.08] p-4">
                      <Pod />
                      <span className="min-w-0 flex-1"><span className="block truncate text-white/85">{c.question}</span><span className="text-sm text-white/50">{c.recordTitle}</span></span>
                      <span className="shrink-0 text-sm text-white/60">{arrivalText(c.opensAt, now)}</span>
                      <button onClick={() => press(c.id, () => void remove(c.id))} className={`shrink-0 rounded-lg px-2 py-1 text-xs hover:text-rose-200 ${armed === c.id ? 'text-rose-200' : 'text-white/40'}`}>{armed === c.id ? '한 번 더 누르면 버려요' : '버리기'}</button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {opened.length > 0 && (
              <section className="mt-6">
                <h3 className="text-sm text-white/55">열어 본 캡슐 {opened.length}개</h3>
                <ul className="mt-2 space-y-2">
                  {opened.map(c => (
                    <li key={c.id}>
                      <button onClick={() => setOpenId(c.id)} className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.08] p-4 text-left hover:border-white/20">
                        <span className="min-w-0 flex-1"><span className="block truncate text-white/85">{c.question}</span><span className="text-sm text-white/50">{c.recordTitle}</span></span>
                        <span className="shrink-0 text-sm text-white/55">{RATINGS.find(r => r.rating === c.rating)?.note ?? '평가 전'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export const CapsuleLayer = () => {
  const buryFor = useAppStore(s => s.capsuleBuryFor);
  const setBuryFor = useAppStore(s => s.setCapsuleBuryFor);
  const vaultOpen = useAppStore(s => s.capsuleVaultOpen);
  const setVaultOpen = useAppStore(s => s.setCapsuleVaultOpen);
  return createPortal(
    <>
      {buryFor && <Bury key={buryFor} recordId={buryFor} onClose={() => setBuryFor(null)} />}
      {vaultOpen && <Vault onClose={() => setVaultOpen(false)} />}
    </>,
    document.body,
  );
};
