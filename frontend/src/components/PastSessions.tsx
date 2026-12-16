import { useEffect, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse } from '../utils/apiError';
import { formatClock, type TalkHistoryItem, type TalkReview } from '../utils/talk';

interface CallLog { id: string; recordId?: string | null; question: string; userAnswer: string; aiFeedback: string; masteryScore: number; date: string }
interface TalkListItem extends TalkHistoryItem { recordIds?: string[] }
interface TalkDetail extends TalkListItem { transcript: string; qa: { question: string; answer: string }[]; review: Partial<TalkReview> }

type Entry =
  | { kind: 'call'; date: string; log: CallLog }
  | { kind: 'talk'; date: string; talk: TalkListItem };

const day = (iso: string) => new Date(iso).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });

/** Past alien calls and talks on this record, to reread what was said and what the feedback was. */
export const PastSessions = ({ recordId, moonId }: { recordId: string; moonId: string }) => {
  const profileId = useAppStore(s => s.profileId);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [olderCalls, setOlderCalls] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [talks, setTalks] = useState<Record<string, TalkDetail | 'loading' | 'failed'>>({});

  useEffect(() => {
    if (!profileId) return;
    const controller = new AbortController();
    const headers = profileHeaders(profileId);
    Promise.all([
      fetch(`${API_BASE}/missions/logs?${new URLSearchParams({ moon_id: moonId })}`, { headers, signal: controller.signal })
        .then(res => readApiResponse<CallLog[]>(res, '')),
      fetch(`${API_BASE}/talks/?limit=50`, { headers, signal: controller.signal })
        .then(res => readApiResponse<TalkListItem[]>(res, '')),
    ])
      .then(([logs, talkList]) => {
        const calls = logs.filter(log => log.recordId === recordId);
        // Calls saved before logs kept their record could be about any note on this moon.
        setOlderCalls(logs.filter(log => !log.recordId).length);
        const mine = talkList.filter(talk => talk.recordIds?.includes(recordId));
        setEntries([
          ...calls.map((log): Entry => ({ kind: 'call', date: log.date, log })),
          ...mine.map((talk): Entry => ({ kind: 'talk', date: talk.createdAt, talk })),
        ].sort((a, b) => b.date.localeCompare(a.date)));
      })
      .catch(() => { if (!controller.signal.aborted) setEntries([]); });
    return () => controller.abort();
  }, [recordId, moonId, profileId]);

  const toggleTalk = (id: string) => {
    setOpenId(openId === id ? null : id);
    if (talks[id] && talks[id] !== 'failed') return;
    setTalks(prev => ({ ...prev, [id]: 'loading' }));
    fetch(`${API_BASE}/talks/${encodeURIComponent(id)}`, { headers: profileHeaders(profileId) })
      .then(res => readApiResponse<TalkDetail>(res, ''))
      .then(detail => setTalks(prev => ({ ...prev, [id]: detail })))
      .catch(() => setTalks(prev => ({ ...prev, [id]: 'failed' })));
  };

  if (entries === null) return null;
  if (entries.length === 0 && olderCalls === 0) return null;

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-panel p-5 text-sm">
      <h2 className="text-white/65">지난 설명</h2>
      {entries.length === 0 && <p className="mt-3 leading-6 text-white/55">이 기록으로 한 통화나 발표가 아직 없어요.</p>}
      <ul className="mt-2 flex flex-col">
        {entries.map(entry => {
          const id = entry.kind === 'call' ? entry.log.id : entry.talk.id;
          const open = openId === id;
          const score = entry.kind === 'call' ? entry.log.masteryScore : entry.talk.score;
          return (
            <li key={id} className="border-b border-white/[0.05] last:border-0">
              <button
                onClick={() => (entry.kind === 'talk' ? toggleTalk(id) : setOpenId(open ? null : id))}
                aria-expanded={open}
                className="-mx-2 flex w-[calc(100%+1rem)] items-baseline justify-between gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-white/[0.05]"
              >
                <span className="min-w-0">
                  <span className="text-white/92">{entry.kind === 'call' ? '외계인 전화' : '발표'}</span>
                  <span className="ml-2 text-xs text-white/60">{day(entry.date)}{entry.kind === 'talk' ? ` · ${formatClock(entry.talk.seconds)}` : ''}</span>
                </span>
                <span className="shrink-0 text-xs text-white/78">{score}/5</span>
              </button>
              {open && entry.kind === 'call' && (
                <div className="mb-3 flex flex-col gap-2 leading-6">
                  <p className="text-white/70">{entry.log.question}</p>
                  <p className="whitespace-pre-wrap text-white/90">{entry.log.userAnswer}</p>
                  <p className="whitespace-pre-wrap rounded-lg bg-white/[0.04] p-3 text-white/85">{entry.log.aiFeedback}</p>
                </div>
              )}
              {open && entry.kind === 'talk' && <TalkBody detail={talks[id]} />}
            </li>
          );
        })}
      </ul>
      {olderCalls > 0 && (
        <p className="mt-3 text-xs leading-5 text-white/45">이 위성의 예전 통화 {olderCalls}건은 어느 기록에 대한 것인지 남아 있지 않아 빠졌어요.</p>
      )}
    </section>
  );
};

const TalkBody = ({ detail }: { detail: TalkDetail | 'loading' | 'failed' | undefined }) => {
  if (!detail || detail === 'loading') return <p className="mb-3 text-white/55">불러오는 중…</p>;
  if (detail === 'failed') return <p className="mb-3 text-danger">발표 기록을 불러오지 못했어요.</p>;
  const { review } = detail;
  const list = (label: string, items?: string[]) => items && items.length > 0 && (
    <div>
      <p className="text-white/65">{label}</p>
      <ul className="mt-1 list-disc pl-5 text-white/88">{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
    </div>
  );
  return (
    <div className="mb-3 flex flex-col gap-3 leading-6">
      <p className="text-white/70">{detail.title}</p>
      {review.summary && <p className="text-white/90">{review.summary}</p>}
      {list('잘한 점', review.strengths)}
      {list('빠뜨린 것', review.missing)}
      {list('틀린 내용', review.mistakes)}
      {list('표현 교정', review.corrections)}
      {detail.qa.length > 0 && list('질의응답', detail.qa.map(turn => `${turn.question} → ${turn.answer}`))}
      <details>
        <summary className="cursor-pointer text-white/65">발표 받아쓰기</summary>
        <p className="mt-2 whitespace-pre-wrap text-white/80">{detail.transcript}</p>
      </details>
    </div>
  );
};
