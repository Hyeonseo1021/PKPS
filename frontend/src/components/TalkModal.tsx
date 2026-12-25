import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { API_BASE } from '../utils/api';
import { getStudyLanguage } from '../utils/languages';
import { KoreanMeaning } from './KoreanMeaning';
import { isMemo } from '../utils/records';
import { speakingFeedback } from '../utils/speakingFeedback';
import {
  AUDIENCES, TALK_MINUTES, formatClock, timeVerdict,
  type Audience, type TalkHistoryItem, type TalkOutline, type TalkReview,
} from '../utils/talk';
import { useAlienVoice, useVoiceRecorder, type Transcription } from '../utils/voice';
import { SpeakingFeedbackPanel } from './SpeakingFeedbackPanel';

const API = `${API_BASE}/talks`;
const MAX_RECORDS = 10;

const appendText = (previous: string, text: string) => (previous.trim() ? `${previous.trimEnd()} ${text}` : text);

type Phase = 'setup' | 'outlining' | 'outline' | 'speaking' | 'review' | 'asking' | 'qa' | 'evaluating' | 'result';

/** Presentation practice: plan, talk for a set time, answer audience questions, get a review. */
export const TalkModal = () => {
  const talkScope = useAppStore(s => s.talkScope);
  if (!talkScope) return null;
  return <TalkContent key={`${talkScope.moonId}:${talkScope.recordId ?? ''}`} moonId={talkScope.moonId} recordId={talkScope.recordId} />;
};

const TalkContent = ({ moonId, recordId }: { moonId: string; recordId?: string }) => {
  const profileId = useAppStore(s => s.profileId);
  const planets = useAppStore(s => s.planets);
  const allRecords = useAppStore(s => s.knowledgeRecords);
  const closeTalk = useAppStore(s => s.closeTalk);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);

  const planet = planets.find(p => p.moons.some(m => m.id === moonId));
  const moon = planet?.moons.find(m => m.id === moonId);
  const notes = allRecords.filter(r => r.moonId === moonId && !isMemo(r));
  const language = getStudyLanguage(planet?.language);

  const [phase, setPhase] = useState<Phase>('setup');
  const [selected, setSelected] = useState<string[]>(() => (recordId ? [recordId] : notes.slice(0, MAX_RECORDS).map(r => r.id)));
  const [audience, setAudience] = useState<Audience>('peer');
  const [minutes, setMinutes] = useState(3);
  const [outline, setOutline] = useState<TalkOutline | null>(null);
  const [transcript, setTranscript] = useState('');
  const [talkSeconds, setTalkSeconds] = useState(0);
  const [talkSpeech, setTalkSpeech] = useState<Transcription[]>([]);
  const [questions, setQuestions] = useState<string[]>([]);
  const [qaIndex, setQaIndex] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [review, setReview] = useState<TalkReview | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [history, setHistory] = useState<TalkHistoryItem[]>([]);
  const busy = useRef(false);

  const title = moon?.name ?? '발표';
  const chosen = notes.filter(r => selected.includes(r.id));

  useEffect(() => {
    if (!profileId) return;
    const controller = new AbortController();
    fetch(`${API}/?limit=5`, { headers: { 'X-Profile-Id': profileId }, signal: controller.signal })
      .then(res => readApiResponse<TalkHistoryItem[]>(res, ''))
      .then(setHistory)
      .catch(() => undefined);
    return () => controller.abort();
  }, [profileId]);

  const handleTranscribed = useCallback((result: Transcription) => {
    if (phase === 'speaking') {
      setTranscript(previous => appendText(previous, result.text));
      setTalkSeconds(seconds => seconds + result.duration);
      setTalkSpeech(list => [...list, result]);
      setPhase('review');
    } else if (phase === 'qa') {
      setAnswers(list => list.map((answer, index) => (index === qaIndex ? appendText(answer, result.text) : answer)));
    }
    // State setters are stable; listed so the React Compiler can keep this memoized.
  }, [phase, qaIndex, setTranscript, setTalkSeconds, setTalkSpeech, setPhase, setAnswers]);
  const recorder = useVoiceRecorder(language.code, handleTranscribed);
  const { speak, stop: stopSpeaking } = useAlienVoice(language.speechTag);

  // Read each audience question aloud once.
  const spoken = useRef(-1);
  useEffect(() => {
    if (phase !== 'qa' || spoken.current === qaIndex || !questions[qaIndex]) return;
    spoken.current = qaIndex;
    speak(questions[qaIndex]);
  }, [phase, qaIndex, questions, speak]);

  const close = () => {
    stopSpeaking();
    closeTalk();
  };

  const post = async <T,>(path: string, body: object, fallback: string) => {
    const res = await fetch(`${API}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId ?? '' },
      body: JSON.stringify({ recordIds: selected, title, audience, minutes, ...body }),
    });
    return readApiResponse<T>(res, fallback);
  };

  // Runs one AI step; on failure shows the message with a retry for that same step.
  const run = async (busyPhase: Phase, step: () => Promise<void>, backTo: Phase, fallback: string) => {
    if (busy.current) return;
    busy.current = true;
    setError('');
    setRetry(null);
    setPhase(busyPhase);
    try {
      await step();
    } catch (cause) {
      setError(requestErrorMessage(cause, fallback));
      setRetry(() => () => void run(busyPhase, step, backTo, fallback));
      setPhase(backTo);
    } finally {
      busy.current = false;
    }
  };

  const makeOutline = () => run('outlining', async () => {
    setOutline(await post<TalkOutline>('outline', {}, '발표 뼈대를 만들지 못했습니다.'));
    setPhase('outline');
  }, 'setup', '발표 뼈대를 만들지 못했습니다. LM Studio를 확인해 주세요.');

  const askQuestions = () => run('asking', async () => {
    const data = await post<{ questions: string[] }>('questions', { transcript }, '질문을 만들지 못했습니다.');
    setQuestions(data.questions);
    setAnswers(data.questions.map(() => ''));
    setQaIndex(0);
    spoken.current = -1;
    setPhase('qa');
  }, 'review', '청중 질문을 만들지 못했습니다. 질의응답 없이 평가할 수도 있어요.');

  const evaluate = (withQa: boolean) => run('evaluating', async () => {
    stopSpeaking();
    const qa = withQa ? questions.map((question, i) => ({ question, answer: answers[i]?.trim() ?? '' })).filter(t => t.answer) : [];
    setReview(await post<TalkReview>('evaluate', { transcript, durationSeconds: Math.round(talkSeconds), qa }, '평가하지 못했습니다.'));
    await Promise.all([fetchRecords(), fetchStudyStats()]);
    setPhase('result');
  }, withQa ? 'qa' : 'review', '발표를 평가하지 못했습니다. LM Studio를 확인한 뒤 다시 시도해 주세요.');

  const startOver = () => {
    setOutline(null);
    setTranscript('');
    setTalkSeconds(0);
    setTalkSpeech([]);
    setQuestions([]);
    setAnswers([]);
    setReview(null);
    setError('');
    setPhase('setup');
  };

  const toggleRecord = (id: string) =>
    setSelected(list => (list.includes(id) ? list.filter(x => x !== id) : list.length < MAX_RECORDS ? [...list, id] : list));

  const toggleRecording = () => {
    if (recorder.state === 'recording') recorder.stop();
    else { stopSpeaking(); void recorder.start(); }
  };

  const liveSeconds = talkSeconds + (recorder.state === 'recording' ? recorder.elapsed : 0);
  const speech = phase === 'result' ? speakingFeedback(talkSpeech, language.code) : null;

  if (!planet || !moon) return null;

  return (
    <div className="space-backdrop fixed inset-0 z-[700] flex flex-col bg-base text-white pointer-events-auto">
      <header className="flex items-center justify-between px-10 pt-8 pb-4">
        <div>
          <h1 className="text-2xl text-white">발표 연습 · {title}</h1>
          <p className="mt-1 text-sm text-white/65">{planet.name} · {language.label}로 발표</p>
        </div>
        <button onClick={close} className="rounded-lg px-4 py-2 text-sm text-white/72 transition-colors hover:bg-white/[0.06] hover:text-white">닫기</button>
      </header>

      <main className="custom-scrollbar flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[60rem] px-10 pt-8 pb-24">
          {error && (
            <div role="alert" className="mb-8 flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-panel p-5 text-white/88">
              <span className="leading-7">{error}</span>
              {retry && <button onClick={retry} className="shrink-0 rounded-lg border border-white/15 px-4 py-2 text-sm hover:bg-white/[0.06]">다시 시도</button>}
            </div>
          )}

          {phase === 'setup' && (
            <div className="flex flex-col gap-10">
              <section>
                <h2 className="text-lg text-white">무엇을 발표할까요</h2>
                <p className="mt-1 text-sm text-white/65">고른 기록이 평가 기준이 되고, 끝나면 이 기록들의 이해도와 복습 일정에 반영돼요. (최대 {MAX_RECORDS}개)</p>
                {notes.length === 0 ? (
                  <p className="mt-4 rounded-xl border border-dashed border-white/15 p-6 text-white/70">이 위성에는 아직 정리된 기록이 없어요. 메모는 발표 자료로 쓰지 않아요.</p>
                ) : (
                  <ul className="mt-4 grid gap-2 md:grid-cols-2">
                    {notes.map(record => {
                      const on = selected.includes(record.id);
                      return (
                        <li key={record.id}>
                          <button
                            onClick={() => toggleRecord(record.id)}
                            aria-pressed={on}
                            className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${on ? 'border-hologram-cyan/50 bg-white/[0.06] text-white' : 'border-white/[0.08] text-white/72 hover:border-white/20'}`}
                          >
                            <span className={`h-4 w-4 shrink-0 rounded border ${on ? 'border-hologram-cyan bg-hologram-cyan' : 'border-white/30'}`} />
                            <span className="truncate">{record.title}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section>
                <h2 className="text-lg text-white">누구 앞에서</h2>
                <div className="mt-4 grid gap-2 md:grid-cols-4">
                  {AUDIENCES.map(option => (
                    <button
                      key={option.value}
                      onClick={() => setAudience(option.value)}
                      aria-pressed={audience === option.value}
                      className={`rounded-xl border px-4 py-3 text-left transition-colors ${audience === option.value ? 'border-hologram-cyan/50 bg-white/[0.06]' : 'border-white/[0.08] hover:border-white/20'}`}
                    >
                      <span className="block text-white">{option.label}</span>
                      <span className="mt-1 block text-xs text-white/65">{option.hint}</span>
                    </button>
                  ))}
                </div>
              </section>

              <section>
                <h2 className="text-lg text-white">몇 분 동안</h2>
                <div className="mt-4 flex gap-2">
                  {TALK_MINUTES.map(value => (
                    <button
                      key={value}
                      onClick={() => setMinutes(value)}
                      aria-pressed={minutes === value}
                      className={`rounded-xl border px-6 py-3 transition-colors ${minutes === value ? 'border-hologram-cyan/50 bg-white/[0.06] text-white' : 'border-white/[0.08] text-white/78 hover:border-white/20'}`}
                    >
                      {value}분
                    </button>
                  ))}
                </div>
              </section>

              <div className="flex flex-wrap gap-3">
                <button disabled={chosen.length === 0} onClick={() => void makeOutline()} className="rounded-xl bg-hologram-cyan px-8 py-3.5 font-medium text-black transition-colors hover:bg-white disabled:opacity-40">발표 뼈대 받고 시작</button>
                <button disabled={chosen.length === 0} onClick={() => setPhase('speaking')} className="rounded-xl border border-white/15 px-8 py-3.5 text-white/90 transition-colors hover:bg-white/[0.06] disabled:opacity-40">바로 발표하기</button>
              </div>

              {history.length > 0 && (
                <section>
                  <h2 className="text-sm text-white/65">지난 발표</h2>
                  <ul className="mt-2 divide-y divide-white/[0.06] text-sm">
                    {history.map(item => (
                      <li key={item.id} className="flex items-center gap-4 py-2.5 text-white/80">
                        <span className="w-24 text-white/60">{new Date(item.createdAt).toLocaleDateString()}</span>
                        <span className="flex-1 truncate">{item.title}</span>
                        <span className="text-white/60">{formatClock(item.seconds)} / {item.minutes}분</span>
                        <span className="w-12 text-right text-white">{item.score} / 5</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          {(phase === 'outlining' || phase === 'asking' || phase === 'evaluating') && (
            <p className="py-24 text-center text-lg text-white/78">
              {phase === 'outlining' && '기록을 읽고 발표 뼈대를 짜는 중이에요…'}
              {phase === 'asking' && '청중이 질문을 고르는 중이에요…'}
              {phase === 'evaluating' && '발표 전체를 듣고 평가하는 중이에요…'}
            </p>
          )}

          {(phase === 'outline' || phase === 'speaking') && (
            <div className="grid gap-10 md:grid-cols-[minmax(0,1fr)_18rem]">
              <section>
                {outline ? (
                  <ol className="flex flex-col gap-4">
                    {outline.opening && <OutlineLine label="도입" text={outline.opening} />}
                    {outline.points.map((point, i) => <OutlineLine key={i} label={`핵심 ${i + 1}`} text={point} />)}
                    {outline.closing && <OutlineLine label="마무리" text={outline.closing} />}
                  </ol>
                ) : (
                  <div className="rounded-2xl border border-white/[0.08] bg-panel p-6">
                    <p className="text-white/70">발표 자료</p>
                    <ul className="mt-3 flex flex-col gap-1.5 text-lg text-white/92">
                      {chosen.map(record => <li key={record.id}>{record.title}</li>)}
                    </ul>
                  </div>
                )}
              </section>

              <aside className="flex flex-col items-center gap-5 self-start rounded-2xl border border-white/[0.08] bg-panel p-6 text-center">
                <p className="text-sm text-white/65">{AUDIENCES.find(a => a.value === audience)?.label} 앞에서 {minutes}분</p>
                <p className={`note-serif text-6xl tabular-nums ${liveSeconds > minutes * 60 ? 'text-warning' : 'text-white'}`}>{formatClock(liveSeconds)}</p>
                <div className="h-1.5 w-full rounded-full bg-white/[0.08]">
                  <div className={`h-full rounded-full ${liveSeconds > minutes * 60 ? 'bg-warning' : 'bg-hologram-cyan'}`} style={{ width: `${Math.min(100, (liveSeconds / (minutes * 60)) * 100)}%` }} />
                </div>
                <button
                  onClick={() => { if (phase === 'outline') setPhase('speaking'); toggleRecording(); }}
                  disabled={recorder.state === 'transcribing'}
                  className={`w-full rounded-xl py-3.5 font-medium transition-colors disabled:cursor-wait disabled:opacity-50 ${recorder.state === 'recording' ? 'border border-danger/60 bg-danger/20 text-danger' : 'bg-hologram-cyan text-black hover:bg-white'}`}
                >
                  {recorder.state === 'recording' ? '발표 끝내기' : recorder.state === 'transcribing' ? '받아쓰는 중…' : talkSeconds > 0 ? '이어서 말하기' : '발표 시작'}
                </button>
                {recorder.state === 'transcribing' && <p className="text-xs leading-5 text-white/65">긴 발표는 받아쓰는 데 1분 넘게 걸릴 수 있어요.</p>}
                {recorder.error && <p role="alert" className="text-sm text-danger">{recorder.error}</p>}
                {recorder.state === 'idle' && (
                  <button onClick={() => setPhase('review')} className="text-xs text-white/60 underline-offset-4 hover:text-white/85 hover:underline">마이크 없이 글로 쓰기</button>
                )}
              </aside>
            </div>
          )}

          {phase === 'review' && (
            <section className="flex flex-col gap-4">
              <div className="flex items-baseline justify-between">
                <h2 className="text-lg text-white">받아쓴 발표</h2>
                {talkSeconds > 0 && <span className="text-sm text-white/70">{formatClock(talkSeconds)} · {timeVerdict(talkSeconds, minutes).label}</span>}
              </div>
              <p className="text-sm text-white/65">잘못 받아쓴 부분이 있으면 고쳐 주세요. 평가는 이 글로 해요.</p>
              <textarea
                value={transcript}
                onChange={e => setTranscript(e.target.value)}
                placeholder="발표할 내용을 그대로 써 보세요."
                className="note-serif custom-scrollbar h-72 w-full resize-y rounded-2xl border border-white/[0.1] bg-panel p-6 text-lg leading-8 text-white/95 outline-none focus:border-white/25"
              />
              <div className="flex flex-wrap gap-3">
                <button disabled={!transcript.trim()} onClick={() => void askQuestions()} className="rounded-xl bg-hologram-cyan px-8 py-3.5 font-medium text-black transition-colors hover:bg-white disabled:opacity-40">청중 질문 받기</button>
                <button disabled={!transcript.trim()} onClick={() => void evaluate(false)} className="rounded-xl border border-white/15 px-6 py-3.5 text-white/90 transition-colors hover:bg-white/[0.06] disabled:opacity-40">질문 없이 평가받기</button>
                <button onClick={() => setPhase('speaking')} className="rounded-xl px-6 py-3.5 text-white/72 transition-colors hover:bg-white/[0.06] hover:text-white">이어서 말하기</button>
              </div>
            </section>
          )}

          {phase === 'qa' && questions[qaIndex] && (
            <section className="flex flex-col gap-5">
              <p className="text-sm text-white/65">청중 질문 {qaIndex + 1} / {questions.length}</p>
              <p className="text-2xl leading-relaxed text-white">{questions[qaIndex]}</p>
              <button onClick={() => speak(questions[qaIndex])} className="self-start text-sm text-white/65 hover:text-white">질문 다시 듣기</button>
              <KoreanMeaning key={questions[qaIndex]} text={questions[qaIndex]} />
              <textarea
                value={answers[qaIndex] ?? ''}
                onChange={e => setAnswers(list => list.map((a, i) => (i === qaIndex ? e.target.value : a)))}
                placeholder={recorder.state === 'recording' ? '듣고 있어요…' : '마이크로 답하거나 직접 써 주세요.'}
                className="custom-scrollbar h-40 w-full resize-y rounded-2xl border border-white/[0.1] bg-panel p-6 text-lg leading-8 text-white/95 outline-none focus:border-white/25"
              />
              {recorder.error && <p role="alert" className="text-sm text-danger">{recorder.error}</p>}
              <div className="flex flex-wrap gap-3">
                <button onClick={toggleRecording} disabled={recorder.state === 'transcribing'} className={`rounded-xl border px-6 py-3.5 transition-colors disabled:opacity-50 ${recorder.state === 'recording' ? 'border-danger/60 bg-danger/20 text-danger' : 'border-white/15 text-white/90 hover:bg-white/[0.06]'}`}>
                  {recorder.state === 'recording' ? `녹음 끝내기 ${formatClock(recorder.elapsed)}` : recorder.state === 'transcribing' ? '받아쓰는 중…' : '말로 답하기'}
                </button>
                <button
                  disabled={recorder.state !== 'idle'}
                  onClick={() => (qaIndex + 1 < questions.length ? setQaIndex(i => i + 1) : void evaluate(true))}
                  className="rounded-xl bg-hologram-cyan px-8 py-3.5 font-medium text-black transition-colors hover:bg-white disabled:opacity-40"
                >
                  {qaIndex + 1 < questions.length ? (answers[qaIndex]?.trim() ? '다음 질문' : '건너뛰기') : '평가받기'}
                </button>
              </div>
            </section>
          )}

          {phase === 'result' && review && (
            <div className="flex flex-col gap-8">
              <section className="flex items-end gap-8">
                <p className="note-serif text-7xl text-white">{review.score}<span className="text-3xl text-white/60"> / 5</span></p>
                <div className="pb-2">
                  {talkSeconds > 0 && (
                    <p className={timeVerdict(talkSeconds, minutes).onTime ? 'text-success' : 'text-warning'}>
                      {formatClock(talkSeconds)} 발표 · {timeVerdict(talkSeconds, minutes).label}
                    </p>
                  )}
                  <p className="mt-1 text-sm text-white/65">기록 {selected.length}개의 이해도와 다음 복습일에 반영했어요.</p>
                </div>
              </section>
              <p className="text-xl leading-9 text-white/95">{review.summary}</p>

              <div className="grid gap-4 md:grid-cols-3">
                <ReviewList title="잘한 점" items={review.strengths} empty="—" />
                <ReviewList title="빠뜨린 핵심" items={review.missing} empty="빠진 것 없이 다뤘어요" />
                <ReviewList title="틀린 내용" items={review.mistakes} empty="틀린 내용은 없었어요" />
              </div>

              {(review.structure || review.qa) && (
                <section className="grid gap-4 md:grid-cols-2">
                  {review.structure && <Note title="구성과 흐름" text={review.structure} />}
                  {review.qa && questions.length > 0 && <Note title="질의응답" text={review.qa} />}
                </section>
              )}

              {review.corrections.length > 0 && <ReviewList title="표현 교정" items={review.corrections} empty="" />}
              {speech && <SpeakingFeedbackPanel feedback={speech} />}

              <div className="flex gap-3">
                <button onClick={startOver} className="rounded-xl border border-white/15 px-6 py-3.5 text-white/90 transition-colors hover:bg-white/[0.06]">다시 발표하기</button>
                <button onClick={close} className="rounded-xl bg-hologram-cyan px-8 py-3.5 font-medium text-black transition-colors hover:bg-white">끝내기</button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

const OutlineLine = ({ label, text }: { label: string; text: string }) => (
  <li className="grid grid-cols-[5rem_1fr] gap-4 rounded-2xl border border-white/[0.08] bg-panel p-5">
    <span className="pt-1 text-sm text-white/60">{label}</span>
    <span className="text-lg leading-8 text-white/95">{text}</span>
  </li>
);

const ReviewList = ({ title, items, empty }: { title: string; items: string[]; empty: string }) => (
  <section className="rounded-2xl border border-white/[0.08] bg-panel p-5">
    <h2 className="text-sm text-white/65">{title}</h2>
    {items.length > 0
      ? <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 leading-7 text-white/92">{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
      : <p className="mt-3 text-white/60">{empty}</p>}
  </section>
);

const Note = ({ title, text }: { title: string; text: string }) => (
  <section className="rounded-2xl border border-white/[0.08] bg-panel p-5">
    <h2 className="text-sm text-white/65">{title}</h2>
    <p className="mt-3 leading-7 text-white/92">{text}</p>
  </section>
);
