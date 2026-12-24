import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore, type FlashGrade, type KnowledgeRecord, type PracticeScope, type Term } from '../store/appStore';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { API_BASE, profileHeaders } from '../utils/api';
import { boldPhrases, buildCloze, htmlToText, isClozeCorrect, type ClozeItem } from '../utils/cloze';
import { type SpaceEvent } from '../utils/spaceEvents';
import { interleave, recordsInScope, scoreFromResults, termsInScope } from '../utils/practice';
import { KoreanMeaning } from './KoreanMeaning';
import { ListenButton } from './ListenButton';
import { DEFAULT_LANGUAGE, getStudyLanguage, needsKoreanMeaning } from '../utils/languages';
import { SHADOW_PASS, compareShadow, shadowSentences, type ShadowResult, type ShadowSentence } from '../utils/shadowing';
import { useAlienVoice, useVoiceRecorder, type Transcription } from '../utils/voice';
import { ENABLED_KEY, emptyTotals, tally, type Confidence } from '../utils/confidence';
import { ConfidenceBar, ConfidenceReport } from './ConfidenceGauge';
import { RaceTrack } from './RaceTrack';
import { raceKey, verdict, type Run } from '../utils/race';


// quick: no AI, starts at once (used by space events).
type Mode = 'mixed' | 'flash' | 'cloze' | 'quiz' | 'quick' | 'shadow';
interface QuizQuestion { id: string; recordId: string; type: 'choice' | 'short'; question: string; choices: string[]; answer: string; explanation?: string }
type Item =
  | { key: string; kind: 'term'; term: Term }
  | { key: string; kind: 'recall'; record: KnowledgeRecord }
  | { key: string; kind: 'cloze'; cloze: ClozeItem; title: string }
  | { key: string; kind: 'quiz'; question: QuizQuestion; title: string }
  | { key: string; kind: 'shadow'; sentence: ShadowSentence; speech: string; language: string };
interface Result { item: Item; correct: boolean; confidence: Confidence | null }

const shuffle = <T,>(list: T[]) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};
const recordIdOf = (item: Item) =>
  item.kind === 'recall' ? item.record.id : item.kind === 'cloze' ? item.cloze.recordId : item.kind === 'quiz' ? item.question.recordId
    : item.kind === 'shadow' ? item.sentence.recordId ?? null : null;

/** Practice: one place for flashcards, fill-in-the-blank, quizzes and a mix, over any scope. */

/** A short name for an item, for the confidence report's lists. */
const itemLabel = (item: Item) => {
  const text = item.kind === 'term' ? item.term.term : item.kind === 'recall' ? item.record.title : item.kind === 'cloze' ? item.title
    : item.kind === 'quiz' ? item.question.question : item.sentence.text;
  return text.length > 60 ? `${text.slice(0, 58)}…` : text;
};
const readEnabled = () => { try { return localStorage.getItem(ENABLED_KEY) !== 'off'; } catch { return true; } };

// Wall-clock time for session length, read only from event handlers.
const clockNow = () => Date.now();

export const PracticeModal = () => {
  const scope = useAppStore(s => s.practiceScope);
  return scope ? <PracticeContent key={JSON.stringify(scope)} scope={scope} /> : null;
};

const PracticeContent = ({ scope }: { scope: PracticeScope }) => {
  const closePractice = useAppStore(s => s.closePractice);
  const openTalk = useAppStore(s => s.openTalk);
  const planets = useAppStore(s => s.planets);
  const records = useAppStore(s => s.knowledgeRecords);
  const terms = useAppStore(s => s.terms);
  const profileId = useAppStore(s => s.profileId);
  const reviewTerm = useAppStore(s => s.reviewTerm);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  const fetchTerms = useAppStore(s => s.fetchTerms);
  const startedAt = useRef(0);
  const setDiaryOpen = useAppStore(s => s.setDiaryOpen);
  const setAlienEncounterPlanetId = useAppStore(s => s.setAlienEncounterPlanetId);
  const setAlienEncounterMoonId = useAppStore(s => s.setAlienEncounterMoonId);
  const setAlienEncounterRecordId = useAppStore(s => s.setAlienEncounterRecordId);

  const [now] = useState(Date.now);
  const scopeRecords = useMemo(() => recordsInScope(scope, records, planets, now), [scope, records, planets, now]);
  const scopeTerms = useMemo(() => termsInScope(scope, terms, records, now), [scope, terms, records, now]);

  const [phase, setPhase] = useState<'setup' | 'loading' | 'running' | 'done'>('setup');
  const [loadingText, setLoadingText] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const savingResults = useRef(false);
  const [lastMode, setLastMode] = useState<Mode | null>(null);
  // Solar flare: a burst for every five answers right in a row.
  const [streak, setStreak] = useState(0);
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [gaugeOn, setGaugeOn] = useState(readEnabled);
  const overall = useAppStore(s => s.achievements?.confidence) ?? emptyTotals();
  const addConfidence = useAppStore(s => s.addConfidence);
  // Racing the last round with the same scope and mode.
  const [ghost, setGhost] = useState<Run | null>(null);
  const [raceSeconds, setRaceSeconds] = useState(0);
  const [raceLine, setRaceLine] = useState('');
  const raceKeyRef = useRef<string | null>(null);
  const timeline = useRef<[number, boolean][]>([]);
  const [bestStreak, setBestStreak] = useState(0);
  const [flare, setFlare] = useState(0);
  const event: SpaceEvent | null = scope.kind === 'event' ? scope.event : null;

  const title = (() => {
    switch (scope.kind) {
      case 'today': return '오늘의 복습';
      case 'planet': return `${planets.find(p => p.id === scope.planetId)?.name ?? '과목'} 연습`;
      case 'moon': return `${planets.flatMap(p => p.moons).find(m => m.id === scope.moonId)?.name ?? '위성'} 연습`;
      case 'record': return `${records.find(r => r.id === scope.recordId)?.title ?? '기록'} 연습`;
      case 'event': return scope.event.title;
      case 'weak': return '약점 연습';
    }
  })();
  const planetIdOfRecord = (record: KnowledgeRecord) => planets.find(p => p.moons.some(m => m.id === record.moonId))?.id;
  const languageOfPlanet = (planetId?: string) => getStudyLanguage(planets.find(p => p.id === planetId)?.language);
  const languageOfRecord = (record?: KnowledgeRecord) => languageOfPlanet(record ? planetIdOfRecord(record) : undefined);
  const hasForeign = scopeRecords.some(r => languageOfRecord(r).code !== DEFAULT_LANGUAGE)
    || scopeTerms.some(t => languageOfPlanet(t.planetId).code !== DEFAULT_LANGUAGE);
  /** Voice tag for listening to an item, or null on Korean planets. */
  const speechOf = (item: Item): string | null => {
    if (item.kind === 'shadow') return item.speech;
    const recordId = recordIdOf(item);
    const planetId = item.kind === 'term' ? item.term.planetId
      : recordId ? planets.find(p => p.moons.some(m => m.id === records.find(r => r.id === recordId)?.moonId))?.id : undefined;
    const language = getStudyLanguage(planets.find(p => p.id === planetId)?.language);
    return language.code === DEFAULT_LANGUAGE ? null : language.speechTag;
  };

  const buildClozes = (list: KnowledgeRecord[], perRecord: number) => list.flatMap(record => {
    const planetId = planetIdOfRecord(record);
    const keywords = [
      ...terms.filter(t => t.sourceRecordId === record.id).map(t => t.term),
      ...terms.filter(t => t.planetId === planetId).map(t => t.term),
      ...boldPhrases(record.content),
      ...record.tags,
    ];
    return buildCloze(record.id, record.content, keywords, perRecord)
      .map((cloze, i): Item => ({ key: `cloze-${record.id}-${i}`, kind: 'cloze', cloze, title: record.title }));
  });

  const loadQuiz = async (list: KnowledgeRecord[], perRecord: number, fresh = false) => {
    const found: Item[] = [];
    let failed = 0;
    for (const [i, record] of list.entries()) {
      setLoadingText(`퀴즈 준비 중 ${i + 1}/${list.length} · 처음 푸는 기록은 AI가 문제를 만드느라 조금 걸려요`);
      try {
        const res = await fetch(`${API_BASE}/practice/questions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId ?? '' },
          body: JSON.stringify({ recordIds: [record.id], fresh }),
        });
        const data = await readApiResponse<{ questions?: QuizQuestion[] }>(res, '퀴즈를 만들지 못했습니다.');
        shuffle(data.questions ?? []).slice(0, perRecord).forEach(question => found.push({
          key: `quiz-${question.id}`, kind: 'quiz', title: record.title,
          question: { ...question, choices: question.type === 'choice' ? shuffle(question.choices) : [] },
        }));
      } catch {
        failed += 1;
      }
    }
    return { found, failed };
  };

  const start = async (mode: Mode, fresh = false) => {
    setLastMode(mode);
    setConfidence(null);
    const key = profileId ? raceKey(scope, mode) : null;
    raceKeyRef.current = key;
    setGhost(null);
    // The last round of this scope and mode, from the profile; it joins as the ghost once it arrives.
    if (key) void useAppStore.getState().loadRace(key).then(run => { if (raceKeyRef.current === key) setGhost(run); });
    setRaceLine('');
    setRaceSeconds(0);
    timeline.current = [];
    setError('');
    setNotice('');
    setPhase('loading');
    setLoadingText('문제를 고르는 중');
    const termCards = scopeTerms.slice(0, mode === 'flash' ? 30 : 10).map((term): Item => ({ key: `term-${term.id}`, kind: 'term', term }));
    let built: Item[] = [];
    let failedQuiz = 0;
    if (mode === 'quick') {
      // Blanks where a note has keywords, otherwise a recall card; then the event's glossary terms.
      const perRecord = scope.kind === 'event' && scope.event.kind === 'comet' ? 1 : 2;
      const fromRecords = scopeRecords.slice(0, 8).flatMap(record => {
        const clozes = buildClozes([record], perRecord);
        return clozes.length > 0 ? clozes : [{ key: `recall-${record.id}`, kind: 'recall', record } as Item];
      });
      built = interleave(fromRecords, shuffle(termCards));
    } else if (mode === 'flash') {
      const recallCards = scopeRecords.filter(r => r.summary.trim()).slice(0, 10).map((record): Item => ({ key: `recall-${record.id}`, kind: 'recall', record }));
      built = interleave(shuffle(termCards), recallCards);
    } else if (mode === 'shadow') {
      // Sentences in the study language, each with its planet's voice and speech-to-text language.
      built = shadowSentences(scopeRecords.filter(r => languageOfRecord(r).code !== DEFAULT_LANGUAGE),
        scopeTerms.filter(t => languageOfPlanet(t.planetId).code !== DEFAULT_LANGUAGE)).map((sentence, i): Item => {
        const language = sentence.termId
          ? languageOfPlanet(scopeTerms.find(t => t.id === sentence.termId)?.planetId)
          : languageOfRecord(scopeRecords.find(r => r.id === sentence.recordId));
        return { key: `shadow-${i}`, kind: 'shadow', sentence, speech: language.speechTag, language: language.code };
      });
    } else if (mode === 'cloze') {
      built = shuffle(buildClozes(scopeRecords.slice(0, 12), 3));
    } else if (mode === 'quiz') {
      const { found, failed } = await loadQuiz(scopeRecords.slice(0, 6), 4, fresh);
      built = found;
      failedQuiz = failed;
    } else {
      const clozes = shuffle(buildClozes(scopeRecords.slice(0, 8), 1));
      const { found, failed } = await loadQuiz(scopeRecords.slice(0, 4), 2, fresh);
      built = interleave(shuffle(termCards), clozes, found);
      failedQuiz = failed;
    }
    if (failedQuiz > 0) setNotice(`기록 ${failedQuiz}개는 퀴즈를 만들지 못해 빠졌어요. LM Studio가 켜져 있는지 확인해 보세요.`);
    if (built.length === 0) {
      setPhase('setup');
      setError(emptyReason(mode));
      return;
    }
    setItems(built);
    setIndex(0);
    setResults([]);
    startedAt.current = clockNow();
    setPhase('running');
  };

  const emptyReason = (mode: Mode) => {
    if (mode === 'flash') return '카드로 만들 용어나 요약이 없어요. 행성의 용어장에 용어를 넣거나, 기록에 한 줄 요약을 적어 보세요.';
    if (mode === 'shadow') return '따라 말할 문장이 없어요. 외국어 행성의 기록이나 용어 예문에 3~22단어짜리 문장이 있어야 해요.';
    if (mode === 'cloze') return '빈칸으로 만들 단어가 없어요. 기록에서 핵심어를 굵게 쓰거나, 태그나 용어장에 넣으면 그 단어가 빈칸이 돼요.';
    if (mode === 'quiz') return '퀴즈를 만들지 못했어요. 기록이 있는지, LM Studio 서버가 켜져 있는지 확인해 보세요.';
    return scope.kind === 'today' ? '오늘 복습할 것이 없어요. 행성이나 위성에서 골라서 연습해 보세요.' : '연습할 재료가 없어요. 기록을 정리하거나 용어장을 채워 보세요.';
  };

  useEffect(() => {
    if (phase !== 'running' || !ghost) return;
    const id = window.setInterval(() => setRaceSeconds(Math.round((clockNow() - startedAt.current) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [phase, ghost]);

  const answer = (correct: boolean) => {
    const item = items[index];
    const nextStreak = correct ? streak + 1 : 0;
    setStreak(nextStreak);
    setBestStreak(best => Math.max(best, nextStreak));
    if (nextStreak > 0 && nextStreak % 5 === 0) {
      setFlare(nextStreak);
      window.setTimeout(() => setFlare(0), 2600);
    }
    timeline.current.push([Math.round((clockNow() - startedAt.current) / 1000), correct]);
    const rated = gaugeOn && item.kind !== 'shadow' ? confidence : null;
    setConfidence(null);
    setResults(prev => [...prev, { item, correct, confidence: rated }]);
    if (index + 1 < items.length) setIndex(index + 1);
    else void finish([...results, { item, correct, confidence: rated }]);
  };

  const gradeTerm = (grade: FlashGrade) => {
    const item = items[index];
    if (item.kind === 'term') void reviewTerm(item.term.id, grade).catch(cause => setNotice(requestErrorMessage(cause, '카드 결과 일부를 저장하지 못했습니다.')));
    answer(grade !== 'again');
  };

  const finish = async (all: Result[]) => {
    setPhase('done');
    if (savingResults.current) return;
    savingResults.current = true;
    // Missed items come back later (meteor shower, weak spots); ones answered right are cleared.
    // With the confidence given before answering: a confident mistake counts double, a lucky guess clears nothing.
    const outcomes = all.flatMap(({ item, correct, confidence }): { kind: 'record' | 'term'; id: string; correct: boolean; confidence: Confidence | null }[] => {
      if (item.kind === 'term') return [{ kind: 'term', id: item.term.id, correct, confidence }];
      if (item.kind === 'shadow' && item.sentence.termId) return [{ kind: 'term', id: item.sentence.termId, correct, confidence }];
      const recordId = recordIdOf(item);
      return recordId ? [{ kind: 'record', id: recordId, correct, confidence }] : [];
    });
    const key = raceKeyRef.current;
    if (key && all.length >= 2) {
      const run: Run = { at: new Date().toISOString(), total: all.length, correct: all.filter(r => r.correct).length,
        seconds: Math.round((clockNow() - startedAt.current) / 1000), answers: timeline.current };
      if (ghost) setRaceLine(verdict(ghost, run));
      void useAppStore.getState().saveRace(key, run);
    }
    if (all.some(r => r.confidence)) {
      void addConfidence(tally(all));
    }
    const byRecord = new Map<string, { correct: number; total: number }>();
    for (const { item, correct } of all) {
      const recordId = recordIdOf(item);
      if (!recordId) continue;
      const entry = byRecord.get(recordId) ?? { correct: 0, total: 0 };
      entry.total += 1;
      if (correct) entry.correct += 1;
      byRecord.set(recordId, entry);
    }
    try {
      if (outcomes.length > 0) {
        const res = await fetch(`${API_BASE}/practice/outcomes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId ?? '' },
          body: JSON.stringify({ outcomes }),
        });
        await readApiResponse(res, '틀린 문제를 저장하지 못했습니다.');
      }
      for (const [recordId, { correct, total }] of byRecord) {
        const score = scoreFromResults(correct, total);
        if (score === null) continue;
        const res = await fetch(`${API_BASE}/practice/record-result`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId ?? '' },
          body: JSON.stringify({ recordId, score }),
        });
        await readApiResponse(res, '복습 일정을 저장하지 못했습니다.');
      }
      const sessionRes = await fetch(`${API_BASE}/practice/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId ?? '' },
        body: JSON.stringify({
          total: all.length,
          correct: all.filter(r => r.correct).length,
          seconds: Math.min(86_400, Math.round((Date.now() - startedAt.current) / 1000)),
        }),
      });
      await readApiResponse(sessionRes, '학습 기록을 저장하지 못했습니다.');
      await Promise.all([fetchRecords(), fetchTerms(), fetchStudyStats()]);
    } catch (cause) {
      setNotice(requestErrorMessage(cause, '복습 일정 일부를 저장하지 못했습니다.'));
    } finally {
      savingResults.current = false;
    }
  };

  const retryWrong = () => {
    setStreak(0);
    setConfidence(null);
    // A retry of only the missed ones is not the same race.
    raceKeyRef.current = null;
    setGhost(null);
    setRaceLine('');
    const wrong = results.filter(r => !r.correct).map(r => r.item);
    setItems(shuffle(wrong));
    setIndex(0);
    setResults([]);
    startedAt.current = clockNow();
    setPhase('running');
  };

  const openRecall = () => {
    closePractice();
    setDiaryOpen(true);
  };
  const openCall = () => {
    const record = scopeRecords[0];
    if (!record) return;
    closePractice();
    const planetId = planetIdOfRecord(record);
    if (planetId) setAlienEncounterPlanetId(planetId);
    setAlienEncounterRecordId(record.id);
    setAlienEncounterMoonId(record.moonId);
  };

  // Presentation practice works on one moon's notes: the moon of this scope, or of its first record.
  const talkMoonId = scope.kind === 'moon' ? scope.moonId : scope.kind === 'record' ? scopeRecords[0]?.moonId : undefined;
  const startTalk = () => {
    if (!talkMoonId) return;
    closePractice();
    openTalk({ moonId: talkMoonId, recordId: scope.kind === 'record' ? scope.recordId : undefined });
  };

  const dueTerms = scopeTerms.length;
  const current = items[index];

  return (
    <div className="space-backdrop fixed inset-0 z-[650] flex flex-col bg-base text-white pointer-events-auto">
      <header className="flex items-center justify-between px-10 pt-8 pb-4">
        <div>
          <h1 className="text-2xl text-white">{title}</h1>
          {phase === 'running' && <p className="mt-1 text-sm text-white/65">{index + 1} / {items.length}</p>}
        </div>
        <button onClick={closePractice} className="rounded-lg px-4 py-2 text-sm text-white/72 transition-colors hover:bg-white/[0.06] hover:text-white">닫기</button>
      </header>
      {phase === 'running' && (
        <div className="mx-10 h-1 rounded-full bg-white/[0.06]">
          <div className="h-full rounded-full bg-hologram-cyan transition-all" style={{ width: `${(index / items.length) * 100}%` }} />
        </div>
      )}
      {phase === 'running' && ghost && <RaceTrack ghost={ghost} share={index / Math.max(1, items.length)} seconds={raceSeconds} />}

      <main className="custom-scrollbar flex-1 overflow-y-auto">
        {phase === 'setup' && event && event.kind !== 'eclipse' && (
          <div className="mx-auto w-full max-w-[44rem] px-10 pt-24 pb-20 text-center">
            <p className="text-sm text-white/65">{EVENT_LABEL[event.kind]}</p>
            <p className="note-serif mt-4 text-4xl leading-tight text-white">{event.title}</p>
            <p className="mt-6 text-lg leading-8 text-white/85">{event.description}</p>
            <p className="mt-3 text-sm text-white/65">기록 {scopeRecords.length}개{scopeTerms.length > 0 ? `, 용어 ${scopeTerms.length}개` : ''} · AI 없이 바로 시작해요</p>
            {error && <p role="alert" className="mt-6 rounded-xl border border-white/10 bg-panel p-5 leading-7 text-white/88">{error}</p>}
            <button autoFocus onClick={() => void start('quick')} className="mt-12 rounded-xl bg-hologram-cyan px-12 py-4 font-medium text-black transition-colors hover:bg-white">{EVENT_ACTION[event.kind]}</button>
          </div>
        )}

        {phase === 'setup' && (!event || event.kind === 'eclipse') && (
          <div className="mx-auto w-full max-w-[64rem] px-10 pt-10 pb-20">
            {event && <p className="mb-6 rounded-xl border border-white/10 bg-panel p-5 leading-7 text-white/88">{event.description}</p>}
            <p className="text-lg text-white/78">
              {scope.kind === 'today' ? '복습할 때가 된' : '이번에 쓸'} 기록 <span className="text-white">{scopeRecords.length}개</span>, 용어 카드 <span className="text-white">{dueTerms}장</span>
            </p>
            {error && <p role="alert" className="mt-6 rounded-xl border border-white/10 bg-panel p-5 leading-7 text-white/88">{error}</p>}

            <div className="mt-10">
              <ModeButton featured title="섞어서 풀기" description="용어 카드, 빈칸, 퀴즈를 번갈아 내요. 매일 하기 좋아요." onClick={() => void start('mixed')} />
            </div>
            <ModeGroup label="보고 떠올리기">
              <ModeButton title="플래시카드" description="용어와 기록 요약을 카드로 넘겨요." onClick={() => void start('flash')} />
              <ModeButton title="빈칸 채우기" description="기록 속 핵심어를 가리고 맞혀요." onClick={() => void start('cloze')} />
              <ModeButton title="복습 퀴즈" description="AI가 객관식·단답형 문제를 내요. 문제는 저장돼 다음엔 바로 나와요." onClick={() => void start('quiz')} />
            </ModeGroup>
            <ModeGroup label="쓰고 설명하기">
              <ModeButton title="백지 회상" description="주제만 보고 3분 동안 기억나는 대로 써요." onClick={openRecall} />
              <ModeButton title="말로 설명하기" description="외계인에게 전화로 설명하고 꼬리 질문에 답해요." onClick={openCall} disabled={scopeRecords.length === 0} />
              {talkMoonId && <ModeButton title="발표 연습" description="정한 시간 동안 발표하고 청중 질문에 답해요." onClick={startTalk} />}
            </ModeGroup>
            {hasForeign && (
              <ModeGroup label="외국어 말하기">
                <ModeButton title="따라 말하기" description="문장을 듣고 따라 말하면 빠진 단어를 보여 줘요." onClick={() => void start('shadow')} />
              </ModeGroup>
            )}
            <label className="mt-8 flex cursor-pointer items-center gap-3 text-white/80">
              <input
                type="checkbox" checked={gaugeOn} className="h-4 w-4 accent-[rgb(var(--accent-rgb))]"
                onChange={e => { setGaugeOn(e.target.checked); try { localStorage.setItem(ENABLED_KEY, e.target.checked ? 'on' : 'off'); } catch { /* not kept */ } }}
              />
              확신도 계기판 <span className="text-sm text-white/50">답하기 전에 확실·아마·모름을 골라요(키 1·2·3). 자신 있게 틀린 문제는 약점 맨 위로 가요.</span>
            </label>
          </div>
        )}

        {phase === 'loading' && (
          <div className="flex h-full items-center justify-center px-10 text-center text-white/78">{loadingText}</div>
        )}

        {phase === 'running' && flare > 0 && (
          <div role="status" className="solar-flare pointer-events-none fixed left-1/2 top-24 z-[700] -translate-x-1/2 rounded-full border border-warning/40 bg-warning/15 px-8 py-3 text-warning backdrop-blur-md">
            태양 플레어 · {flare}연속 정답
          </div>
        )}

        {phase === 'running' && current && (
          <div className="mx-auto w-full max-w-[56rem] px-10 pt-14 pb-20">
            {notice && <p className="mb-6 text-sm text-white/70">{notice}</p>}
            {gaugeOn && current.kind !== 'shadow' && <ConfidenceBar value={confidence} onChange={setConfidence} />}
            {current.kind === 'term' && <TermCard key={current.key} term={current.term} speech={speechOf(current)} onGrade={gradeTerm} />}
            {current.kind === 'recall' && <RecallCard key={current.key} record={current.record} onAnswer={answer} />}
            {current.kind === 'cloze' && <ClozeCard key={current.key} cloze={current.cloze} title={current.title} speech={speechOf(current)} onAnswer={answer} />}
            {current.kind === 'shadow' && <ShadowCard key={current.key} sentence={current.sentence.text} speechTag={current.speech} language={current.language} onAnswer={answer} />}
            {current.kind === 'quiz' && <QuizCard key={current.key} question={current.question} title={current.title} speech={speechOf(current)} onAnswer={answer} />}
          </div>
        )}

        {phase === 'done' && (
          <div className="mx-auto w-full max-w-[48rem] px-10 pt-20 pb-20 text-center">
            <p className="text-white/70">끝났어요</p>
            <p className="note-serif mt-3 text-6xl text-white">{results.filter(r => r.correct).length} / {results.length}</p>
            {event && <p className="mt-4 text-lg text-white/90">{eventOutcome(event, results.filter(r => r.correct).length, results.length)}</p>}
            {bestStreak >= 3 && <p className="mt-2 text-sm text-warning">최고 {bestStreak}연속 정답</p>}
            {raceLine && <p className="mt-4 text-lg text-hologram-cyan">{raceLine}</p>}
            <p className="mt-4 text-white/78">결과에 맞춰 기록의 이해도와 다음 복습 날짜를 바꾸고, 오늘 학습 기록에 더했어요.</p>
            {gaugeOn && (
              <ConfidenceReport
                session={tally(results)} overall={overall}
                risky={results.filter(r => r.confidence === 'sure' && !r.correct).map(r => itemLabel(r.item))}
                lucky={results.filter(r => r.confidence === 'guess' && r.correct).map(r => itemLabel(r.item))}
              />
            )}
            {notice && <p className="mt-4 text-sm text-white/70">{notice}</p>}
            <div className="mt-10 flex justify-center gap-3">
              {results.some(r => !r.correct) && (
                <button onClick={retryWrong} className="rounded-xl border border-white/15 px-6 py-3 text-sm text-white/90 transition-colors hover:bg-white/[0.06]">틀린 것만 다시</button>
              )}
              {results.some(r => r.item.kind === 'quiz') && lastMode && (
                <button
                  onClick={() => void start(lastMode, true)}
                  title="AI가 이번과 다른 문제를 새로 만들어요"
                  className="rounded-xl border border-white/15 px-6 py-3 text-sm text-white/90 transition-colors hover:bg-white/[0.06]"
                >
                  새 문제로 다시
                </button>
              )}
              <button onClick={() => { setPhase('setup'); setResults([]); }} className="rounded-xl border border-white/15 px-6 py-3 text-sm text-white/90 transition-colors hover:bg-white/[0.06]">다른 방식으로</button>
              <button onClick={closePractice} className="rounded-xl bg-hologram-cyan px-6 py-3 text-sm font-medium text-black transition-colors hover:bg-white">닫기</button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

const EVENT_LABEL: Record<SpaceEvent['kind'], string> = { comet: '돌발 퀴즈', blackhole: '잊혀가는 기록 구하기', eclipse: '행성 집중', meteor: '틀린 문제 다시' };
const EVENT_ACTION: Record<SpaceEvent['kind'], string> = { comet: '혜성 잡기', blackhole: '기록 꺼내기', eclipse: '시작', meteor: '유성우 맞기' };

function eventOutcome(event: SpaceEvent, correct: number, total: number) {
  switch (event.kind) {
    case 'comet': return correct === total ? '혜성을 통째로 잡았어요.' : `혜성 조각 ${correct}개를 잡았어요.`;
    case 'blackhole': return correct === total ? '빨려 들어가던 기록을 모두 꺼냈어요.' : `${total}개 중 ${correct}개를 꺼냈어요. 나머지는 다음 복습에서 다시 나와요.`;
    case 'meteor': return correct === total ? '유성우를 다 맞혔어요. 틀린 목록이 비었어요.' : `${correct}개를 맞혔어요. 또 틀린 ${total - correct}개는 다음 유성우에 다시 와요.`;
    case 'eclipse': return '일식이 지나갔어요.';
  }
}

/** Shadowing: hear the sentence, say it back, see which words came through. */
const ShadowCard = ({ sentence, speechTag, language, onAnswer }: { sentence: string; speechTag: string; language: string; onAnswer: (correct: boolean) => void }) => {
  const [hidden, setHidden] = useState(false);
  const [result, setResult] = useState<{ heard: string; check: ShadowResult } | null>(null);
  const { speak } = useAlienVoice(speechTag, { pitch: 1, rate: 0.95 });
  const handleHeard = useCallback((heard: Transcription) => setResult({ heard: heard.text, check: compareShadow(sentence, heard.text) }), [sentence]);
  const recorder = useVoiceRecorder(language, handleHeard);
  // Play it once when the card comes up.
  const played = useRef(false);
  useEffect(() => {
    if (played.current) return;
    played.current = true;
    const timer = window.setTimeout(() => speak(sentence), 300);
    return () => window.clearTimeout(timer);
  }, [speak, sentence]);

  const passed = result ? result.check.score >= SHADOW_PASS : false;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <p className="text-sm text-white/65">따라 말하기</p>
        <button onClick={() => setHidden(h => !h)} className="text-sm text-white/60 hover:text-white">{hidden ? '글자 보기' : '글자 숨기고 듣기'}</button>
      </div>
      <p className="note-serif mt-4 text-3xl leading-snug text-white">
        {result
          ? result.check.words.map((w, i) => <span key={i} className={w.said ? 'text-success' : 'text-danger underline decoration-2 underline-offset-4'}>{w.word}{' '}</span>)
          : hidden ? <span className="text-white/45">들리는 대로 따라 말해 보세요</span> : sentence}
      </p>
      <ListenButton text={sentence} speechTag={speechTag} className="mt-5" />

      {!result ? (
        <div className="mt-10">
          <button
            onClick={() => (recorder.state === 'recording' ? recorder.stop() : void recorder.start())}
            disabled={recorder.state === 'transcribing'}
            className={`rounded-xl px-6 py-3 text-sm font-medium transition-colors disabled:cursor-wait disabled:opacity-50 ${recorder.state === 'recording' ? 'border border-danger/60 bg-danger/20 text-danger' : 'bg-hologram-cyan text-black hover:bg-white'}`}
          >
            {recorder.state === 'recording' ? '다 말했어요' : recorder.state === 'transcribing' ? '받아쓰는 중…' : '🎙 따라 말하기'}
          </button>
          {recorder.error && <p role="alert" className="mt-3 text-sm text-danger">{recorder.error}</p>}
        </div>
      ) : (
        <div className="mt-8 rounded-2xl border border-white/[0.08] bg-panel p-6">
          <p className={passed ? 'text-success' : 'text-white/90'}>
            {passed ? `잘했어요. ${result.check.score}% 맞았어요.` : `${result.check.score}% 들렸어요. 빨간 단어를 다시 들어 보세요.`}
          </p>
          <p className="mt-2 text-white/72">들린 말: {result.heard}</p>
          {result.check.extra.length > 0 && <p className="mt-1 text-sm text-white/60">문장에 없는 말: {result.check.extra.join(', ')}</p>}
          <KoreanMeaning text={sentence} className="mt-4" />
          <div className="mt-6 flex gap-2">
            <button onClick={() => setResult(null)} className={secondary}>다시 말하기</button>
            <button autoFocus onClick={() => onAnswer(passed)} className={primary}>다음</button>
          </div>
        </div>
      )}
    </div>
  );
};

const ModeGroup = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <section className="mt-8">
    <h3 className="mb-3 text-sm text-white/55">{label}</h3>
    <div className="grid gap-3 md:grid-cols-3">{children}</div>
  </section>
);

const ModeButton = ({ title, description, onClick, featured = false, disabled = false }: { title: string; description: string; onClick: () => void; featured?: boolean; disabled?: boolean }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className={`w-full rounded-2xl border text-left transition-colors disabled:opacity-35 ${featured
      ? 'flex items-center justify-between gap-6 border-hologram-cyan/30 bg-hologram-cyan/[0.06] p-6 hover:bg-hologram-cyan/[0.1]'
      : 'border-white/[0.08] bg-panel p-5 hover:border-white/20'}`}
  >
    <span className="min-w-0">
      {featured && <span className="mb-1.5 inline-block rounded-full bg-hologram-cyan/15 px-2.5 py-0.5 text-xs text-hologram-cyan">오늘 추천</span>}
      <span className="block text-lg text-white">{title}</span>
      <span className="mt-1 block text-sm leading-6 text-white/65">{description}</span>
    </span>
    {featured && <span className="shrink-0 rounded-xl bg-hologram-cyan px-5 py-2.5 text-sm font-medium text-black">시작</span>}
  </button>
);

const Prompt = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <>
    <p className="text-sm text-white/65">{label}</p>
    <div className="note-serif mt-4 text-3xl leading-snug text-white">{children}</div>
  </>
);

const primary = 'rounded-xl bg-hologram-cyan px-6 py-3 text-sm font-medium text-black transition-colors hover:bg-white';
const secondary = 'rounded-xl border border-white/15 px-5 py-3 text-sm text-white/90 transition-colors hover:bg-white/[0.06]';

const TermCard = ({ term, speech, onGrade }: { term: Term; speech: string | null; onGrade: (grade: FlashGrade) => void }) => {
  const [flipped, setFlipped] = useState(false);
  return (
    <div>
      <Prompt label="용어 카드">{term.term}</Prompt>
      {speech && <ListenButton text={term.term} speechTag={speech} className="mt-4" />}
      {!flipped ? (
        <button autoFocus onClick={() => setFlipped(true)} className={`${primary} mt-12`}>뜻 보기</button>
      ) : (
        <>
          <div className="mt-8 rounded-2xl border border-white/[0.08] bg-panel p-6">
            <p className="text-xl leading-9 text-white/95">{term.definition}</p>
            {term.example && <p className="mt-3 leading-7 text-white/72">{term.example}</p>}
            {speech && term.example && needsKoreanMeaning(term.example) && <ListenButton text={term.example} speechTag={speech} className="mt-3" />}
          </div>
          <p className="mt-8 text-sm text-white/65">얼마나 잘 떠올렸나요?</p>
          <div className="mt-3 grid grid-cols-4 gap-2">
            <button onClick={() => onGrade('again')} className={secondary}>몰랐음</button>
            <button onClick={() => onGrade('hard')} className={secondary}>겨우</button>
            <button onClick={() => onGrade('good')} className={secondary}>알았음</button>
            <button onClick={() => onGrade('easy')} className={secondary}>쉬웠음</button>
          </div>
        </>
      )}
    </div>
  );
};

const RecallCard = ({ record, onAnswer }: { record: KnowledgeRecord; onAnswer: (correct: boolean) => void }) => {
  const [flipped, setFlipped] = useState(false);
  return (
    <div>
      <Prompt label="이 기록의 핵심은?">{record.title}</Prompt>
      {!flipped ? (
        <button autoFocus onClick={() => setFlipped(true)} className={`${primary} mt-12`}>요약 보기</button>
      ) : (
        <>
          <div className="mt-8 rounded-2xl border border-white/[0.08] bg-panel p-6 text-xl leading-9 text-white/95">
            {record.summary.trim() || `${htmlToText(record.content).slice(0, 400)}${htmlToText(record.content).length > 400 ? '…' : ''}`}
          </div>
          <div className="mt-8 flex gap-2">
            <button onClick={() => onAnswer(false)} className={secondary}>떠올리지 못했음</button>
            <button onClick={() => onAnswer(true)} className={primary}>떠올렸음</button>
          </div>
        </>
      )}
    </div>
  );
};

const ClozeCard = ({ cloze, title, speech, onAnswer }: { cloze: ClozeItem; title: string; speech: string | null; onAnswer: (correct: boolean) => void }) => {
  const [input, setInput] = useState('');
  const [checked, setChecked] = useState<boolean | null>(null);
  const check = () => { if (input.trim()) setChecked(isClozeCorrect(input, cloze.answer)); };
  return (
    <div>
      <p className="text-sm text-white/65">빈칸 채우기 · {title}</p>
      <p className="note-serif mt-4 text-3xl leading-[1.7] text-white">
        {cloze.parts.map((part, i) => typeof part === 'string'
          ? <span key={i}>{part}</span>
          : <span key={i} className={`mx-1 inline-block min-w-24 border-b-2 px-1 text-center ${checked === null ? 'border-white/40 text-white/45' : checked ? 'border-success text-success' : 'border-danger text-danger'}`}>{checked === null ? ' ' : cloze.answer}</span>)}
      </p>
      {checked === null ? (
        <div className="mt-10 flex gap-2">
          <input
            autoFocus
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') check(); }}
            placeholder="빈칸에 들어갈 말"
            className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/20 px-4 py-3 text-lg text-white outline-none placeholder:text-white/45 focus:border-white/35"
          />
          <button onClick={check} className={primary}>확인</button>
          <button onClick={() => setChecked(false)} className={secondary}>모르겠어요</button>
        </div>
      ) : (
        <div className="mt-10">
          <p className={checked ? 'text-success' : 'text-white/85'}>{checked ? '맞았어요.' : input.trim() ? `"${input.trim()}"이 아니라 "${cloze.answer}"예요.` : `정답은 "${cloze.answer}"예요.`}</p>
          {speech && <ListenButton text={cloze.parts.map(part => (typeof part === 'string' ? part : cloze.answer)).join('')} speechTag={speech} className="mt-4" />}
          <KoreanMeaning text={cloze.parts.map(part => (typeof part === 'string' ? part : cloze.answer)).join('')} className="mt-4" />
          <button autoFocus onClick={() => onAnswer(checked)} className={`${primary} mt-6`}>다음</button>
        </div>
      )}
    </div>
  );
};

type ShortVerdict = { correct: boolean; reason: string; by: 'match' | 'ai' } | { correct: null; reason: string; by: 'self' };

const QuizCard = ({ question, title, speech, onAnswer }: { question: QuizQuestion; title: string; speech: string | null; onAnswer: (correct: boolean) => void }) => {
  const profileId = useAppStore(s => s.profileId);
  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [checking, setChecking] = useState(false);
  const [verdict, setVerdict] = useState<ShortVerdict | null>(null);
  const isChoice = question.type === 'choice';
  const correct = isChoice ? picked === question.answer : null;

  // Same words count at once; otherwise the AI judges the meaning. Without the AI, the learner decides.
  const checkShort = async () => {
    const given = draft.trim();
    if (!given) { setVerdict({ correct: null, reason: '', by: 'self' }); return; }
    if (isClozeCorrect(given, question.answer)) { setVerdict({ correct: true, reason: '', by: 'match' }); return; }
    setChecking(true);
    try {
      const res = await fetch(`${API_BASE}/practice/grade-short`, {
        method: 'POST',
        headers: profileHeaders(profileId, true),
        body: JSON.stringify({ recordId: question.recordId, question: question.question, expected: question.answer, given }),
      });
      const result = await readApiResponse<{ correct: boolean; reason: string }>(res, '');
      setVerdict({ ...result, by: 'ai' });
    } catch {
      setVerdict({ correct: null, reason: 'AI 채점을 하지 못했어요. 모범 답과 비교해서 직접 골라 주세요.', by: 'self' });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div>
      <p className="text-sm text-white/65">{isChoice ? '객관식' : '단답형'} · {title}</p>
      <p className="note-serif mt-4 text-3xl leading-snug text-white">{question.question}</p>
      {speech && <ListenButton text={question.question} speechTag={speech} className="mt-4" />}
      {isChoice ? (
        <div className="mt-10 flex flex-col gap-2">
          {question.choices.map(choice => {
            const state = picked === null ? '' : choice === question.answer ? 'border-success/60 bg-success/10 text-white' : choice === picked ? 'border-danger/60 bg-danger/10 text-white' : 'opacity-50';
            return (
              <button key={choice} disabled={picked !== null} onClick={() => setPicked(choice)} className={`rounded-xl border border-white/[0.1] px-5 py-4 text-left text-lg text-white/92 transition-colors enabled:hover:bg-white/[0.05] ${state}`}>
                {choice}
              </button>
            );
          })}
        </div>
      ) : !verdict ? (
        <div className="mt-10">
          <textarea
            autoFocus
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void checkShort(); } }}
            rows={3}
            disabled={checking}
            placeholder="답을 적고 Enter (비워 두면 정답만 볼게요)"
            className="w-full resize-none rounded-xl border border-white/15 bg-black/20 px-4 py-3 text-lg text-white outline-none placeholder:text-white/45 focus:border-white/35"
          />
          <button onClick={() => void checkShort()} disabled={checking} className={`${primary} mt-3`}>{checking ? '채점 중…' : draft.trim() ? '확인' : '정답 보기'}</button>
        </div>
      ) : null}

      {(picked !== null || verdict) && (
        <div className="mt-8 rounded-2xl border border-white/[0.08] bg-panel p-6">
          {isChoice
            ? <p className={correct ? 'text-success' : 'text-danger'}>{correct ? '맞았어요.' : `정답은 "${question.answer}"예요.`}</p>
            : (
              <>
                {verdict?.correct === true && <p className="text-success">맞았어요.{verdict.reason && <span className="ml-1 text-white/78">{verdict.reason}</span>}</p>}
                {verdict?.correct === false && <p className="text-danger">아쉬워요.{verdict.reason && <span className="ml-1 text-white/78">{verdict.reason}</span>}</p>}
                {verdict?.correct === null && verdict.reason && <p className="text-white/78">{verdict.reason}</p>}
                <p className="mt-2 text-lg text-white">모범 답: {question.answer}</p>
              </>
            )}
          {question.explanation && <p className="mt-2 leading-7 text-white/78">{question.explanation}</p>}
          {speech && <ListenButton text={question.answer} speechTag={speech} className="mt-4" />}
          <KoreanMeaning text={question.answer} className="mt-4" />
        </div>
      )}
      {picked !== null && <button autoFocus onClick={() => onAnswer(Boolean(correct))} className={`${primary} mt-6`}>다음</button>}
      {verdict && verdict.correct !== null && (
        <div className="mt-6 flex items-center gap-4">
          <button autoFocus onClick={() => onAnswer(verdict.correct === true)} className={primary}>다음</button>
          {verdict.by === 'ai' && (
            <button onClick={() => onAnswer(verdict.correct !== true)} className="text-sm text-white/65 underline-offset-4 hover:text-white/88 hover:underline">
              {verdict.correct ? '사실 틀렸어요' : '사실 맞았어요'}
            </button>
          )}
        </div>
      )}
      {verdict && verdict.correct === null && (
        <div className="mt-6 flex gap-2">
          <button onClick={() => onAnswer(false)} className={secondary}>틀렸어요</button>
          <button onClick={() => onAnswer(true)} className={primary}>맞았어요</button>
        </div>
      )}
    </div>
  );
};
