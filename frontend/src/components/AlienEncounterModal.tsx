import { useState, useEffect, useRef, useCallback } from 'react';
import { useAppStore, type Planet } from '../store/appStore';
import { ApiRequestError, readApiResponse, requestErrorMessage } from '../utils/apiError';
import { API_BASE } from '../utils/api';
import { HologramAlien } from './HologramAlien';
import { getStudyLanguage } from '../utils/languages';
import { KoreanMeaning } from './KoreanMeaning';
import { useAlienVoice, useVoiceRecorder, type Transcription } from '../utils/voice';
import { speakingFeedback, type SpeakingFeedback } from '../utils/speakingFeedback';
import { SpeakingFeedbackPanel } from './SpeakingFeedbackPanel';
import { subject } from '../utils/focusVoyage';

interface CallTurn { question: string; answer: string }
/** The planet's alien (see backend alien_service) and the earlier call it remembers. */
interface Persona { id: string; name: string; title: string }
interface Memory { date: string; question: string; score: number }
const MAX_FOLLOW_UPS = 2;
const memoryDate = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '지난번' : `${d.getMonth() + 1}월 ${d.getDate()}일`; };

export const AlienEncounterModal = () => {
  const alienEncounterPlanetId = useAppStore(s => s.alienEncounterPlanetId);
  const alienEncounterMoonId = useAppStore(s => s.alienEncounterMoonId);
  const alienEncounterRecordId = useAppStore(s => s.alienEncounterRecordId);
  const selectedMoonId = useAppStore(s => s.selectedMoonId);
  const planets = useAppStore(s => s.planets);
  const activeMoonId = alienEncounterMoonId || selectedMoonId || (alienEncounterPlanetId ? planets.find(p => p.id === alienEncounterPlanetId)?.moons[0]?.id : null) || null;
  const activePlanetId = alienEncounterPlanetId || planets.find(p => p.moons?.some(m => m.id === activeMoonId))?.id;
  const planet = planets.find(p => p.id === activePlanetId);
  if ((!alienEncounterPlanetId && !alienEncounterMoonId) || !planet) return null;
  return <AlienEncounterContent key={`${planet.id}:${activeMoonId ?? ''}:${alienEncounterRecordId ?? ''}`} activeMoonId={activeMoonId} requestedRecordId={alienEncounterRecordId} planet={planet} />;
};

const AlienEncounterContent = ({ activeMoonId, requestedRecordId, planet }: { activeMoonId: string | null; requestedRecordId: string | null; planet: Planet }) => {
  const returnToMainScreen = useAppStore(s => s.returnToMainScreen);
  const profileId = useAppStore(s => s.profileId);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);

  const [status, setStatus] = useState<'connecting' | 'questioning' | 'answering' | 'evaluating' | 'finished' | 'error'>(activeMoonId ? 'connecting' : 'error');
  const [question, setQuestion] = useState('');
  const [recordId, setRecordId] = useState<string | null>(null);
  const [userAnswer, setUserAnswer] = useState('');
  const [feedback, setFeedback] = useState('');
  const [score, setScore] = useState(0);
  const [errorMessage, setErrorMessage] = useState(activeMoonId ? '' : '이 행성에 학습 위성을 먼저 추가해 주세요.');
  const [errorPhase, setErrorPhase] = useState<'question' | 'evaluation'>('question');
  const [retryCount, setRetryCount] = useState(0);
  const evaluationInFlight = useRef(false);
  // The whole call: the first question and answer, then each follow-up exchange.
  const firstTurn = useRef<CallTurn | null>(null);
  const [followUps, setFollowUps] = useState<CallTurn[]>([]);
  const [inFollowUp, setInFollowUp] = useState(false);
  const spokenAnswers = useRef<Transcription[]>([]);
  const [speech, setSpeech] = useState<SpeakingFeedback | null>(null);
  const [persona, setPersona] = useState<Persona | null>(null);
  const [memory, setMemory] = useState<Memory | null>(null);

  // The planet's language decides what the alien speaks and what Whisper listens for.
  const studyLanguage = getStudyLanguage(planet.language);
  const { speak, stop: stopSpeaking, speaking } = useAlienVoice(studyLanguage.speechTag);
  const spokenQuestion = useRef('');
  const handleTranscribed = useCallback((result: Transcription) => {
    spokenAnswers.current.push(result);
    setUserAnswer(previous => (previous.trim() ? `${previous.trimEnd()} ${result.text}` : result.text));
    setStatus(current => (current === 'questioning' ? 'answering' : current));
  }, []);
  const recorder = useVoiceRecorder(studyLanguage.code, handleTranscribed);

  // Read each new question aloud once when it appears.
  useEffect(() => {
    if (status !== 'questioning' || !question || spokenQuestion.current === question) return;
    spokenQuestion.current = question;
    speak(question);
  }, [status, question, speak]);

  const toggleRecording = () => {
    if (recorder.state === 'recording') {
      recorder.stop();
    } else {
      stopSpeaking();
      void recorder.start();
    }
  };

  useEffect(() => {
    if (activeMoonId) {
      let cancelled = false;
      let timer: number | undefined;
      const controller = new AbortController();
      // Fetch mission question using the specific moon/record ID[cite: 5]
      const params = new URLSearchParams({ moon_id: activeMoonId });
      if (requestedRecordId) params.set('record_id', requestedRecordId);
      fetch(`${API_BASE}/missions/daily?${params}`, {
        headers: { 'X-Profile-Id': profileId ?? '' }, signal: controller.signal
      })
        .then(res => readApiResponse<{ question?: unknown; record_id?: unknown; persona?: Persona | null; memory?: Memory | null }>(res, '질문을 가져오지 못했습니다. 다시 시도해 주세요.'))
        .then(data => {
          if (cancelled) return;
          if (typeof data.question !== 'string' || !data.question.trim()) {
            throw new ApiRequestError('AI가 올바른 질문을 보내지 않았습니다. 다시 시도해 주세요.');
          }
          if (typeof data.record_id !== 'string' || !data.record_id.trim() || (requestedRecordId && data.record_id !== requestedRecordId)) {
            throw new ApiRequestError('AI가 다른 학습 기록을 선택했습니다. 다시 시도해 주세요.');
          }
          setRecordId(data.record_id);
          setQuestion(data.question);
          setPersona(data.persona ?? null);
          setMemory(data.memory ?? null);
          timer = window.setTimeout(() => setStatus('questioning'), 1500);
        })
        .catch(err => {
          if (cancelled) return;
          console.error(err);
          setErrorMessage(requestErrorMessage(err, '질문을 가져오지 못했습니다. 백엔드와 AI 서버 연결을 확인해 주세요.'));
          setErrorPhase('question');
          setStatus('error');
        });
      return () => {
        cancelled = true;
        controller.abort();
        if (timer !== undefined) window.clearTimeout(timer);
      };
    }
  }, [activeMoonId, requestedRecordId, profileId, retryCount]);

  const post = async <T,>(path: string, turns: CallTurn[], fallback: string) => {
    const first = firstTurn.current!;
    const res = await fetch(`${API_BASE}/missions/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId ?? '' },
      body: JSON.stringify({ moonId: activeMoonId, recordId, question: first.question, userAnswer: first.answer, followUps: turns }),
    });
    return readApiResponse<T>(res, fallback);
  };

  const evaluateCall = async (turns: CallTurn[]) => {
    setStatus('evaluating');
    try {
      const data = await post<{ aiFeedback?: unknown; masteryScore?: unknown }>('evaluate', turns, '평가 결과를 가져오지 못했습니다. 다시 시도해 주세요.');
      if (typeof data.aiFeedback !== 'string' || !data.aiFeedback.trim() || typeof data.masteryScore !== 'number' || data.masteryScore < 1 || data.masteryScore > 5) {
        throw new ApiRequestError('AI 평가 결과가 올바르지 않습니다. 다시 시도해 주세요.');
      }
      setFeedback(data.aiFeedback);
      setScore(data.masteryScore);
      setSpeech(speakingFeedback(spokenAnswers.current, studyLanguage.code));
      await Promise.all([fetchRecords(), fetchStudyStats()]);
      setStatus('finished');
    } catch (e) {
      console.error(e);
      setErrorMessage(requestErrorMessage(e, '평가 중 오류가 발생했습니다. 백엔드와 AI 서버 연결을 확인해 주세요.'));
      setErrorPhase('evaluation');
      setStatus('error');
    }
  };

  const handleSubmit = async () => {
    const answer = userAnswer.trim();
    if (!answer || !activeMoonId || !recordId || evaluationInFlight.current || recorder.state !== 'idle') return;
    evaluationInFlight.current = true;
    stopSpeaking();
    let turns = followUps;
    if (!firstTurn.current) firstTurn.current = { question, answer };
    else turns = [...followUps, { question, answer }];
    setFollowUps(turns);
    setStatus('evaluating');
    try {
      // The alien may ask about a gap in the explanation before grading. A failed follow-up just skips to grading.
      let next: string | null = null;
      if (turns.length < MAX_FOLLOW_UPS) {
        try {
          const data = await post<{ followUp?: unknown }>('followup', turns, '꼬리 질문을 만들지 못했습니다.');
          if (typeof data.followUp === 'string' && data.followUp.trim()) next = data.followUp.trim();
        } catch (e) {
          console.warn('follow-up skipped', e);
        }
      }
      if (next) {
        setInFollowUp(true);
        setQuestion(next);
        setUserAnswer('');
        setStatus('questioning');
      } else {
        await evaluateCall(turns);
      }
    } finally {
      evaluationInFlight.current = false;
    }
  };

  const retryEvaluation = async () => {
    if (evaluationInFlight.current) return;
    evaluationInFlight.current = true;
    try {
      await evaluateCall(followUps);
    } finally {
      evaluationInFlight.current = false;
    }
  };

  const handleClose = () => {
    stopSpeaking();
    // Hanging up goes back to the solar system, not to the planet or moon the call started from.
    returnToMainScreen();
    setUserAnswer('');
    setFeedback('');
    setScore(0);
    setErrorMessage('');
    setStatus('connecting');
  };

  const retryQuestion = () => {
    if (!activeMoonId) return;
    setStatus('connecting');
    setErrorMessage('');
    setQuestion('');
    setRecordId(null);
    setUserAnswer('');
    setScore(0);
    setRetryCount(count => count + 1);
  };

  return (
    <div className="fixed inset-0 z-[10000] flex pointer-events-auto bg-base font-sans">
      <div className="relative h-full w-full overflow-hidden flex flex-col justify-between">

        {/* 홀로그램 투영: 이미지의 색과 밝기는 고정하고, 합성 가능한 층만 움직인다. */}
        <div className="alien-hologram absolute inset-0 z-0" aria-hidden="true">
          <HologramAlien />
          <div className="alien-hologram__scanlines" />
          <div className="alien-hologram__sweep" />
          <div className="alien-hologram__vignette" />
        </div>

        {/* 2. 상단 UI (클린 글래스모피즘 알림창) */}
        <div className="relative z-20 flex justify-between items-start p-10 w-full pointer-events-none">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-4 bg-white/5 backdrop-blur-xl px-6 py-3 rounded-full border border-white/10 shadow-[0_10px_30px_rgba(0,0,0,0.5)]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444] animate-pulse shadow-[0_0_12px_rgba(var(--danger-rgb),0.9)]" />
              <span className="text-white/95 tracking-[0.2em] text-sm font-medium pt-px uppercase">통화 중</span>
            </div>
            {persona && (
              <div className="self-start rounded-full border border-white/10 bg-white/5 px-5 py-2 backdrop-blur-md">
                <p className="text-sm text-white/90">{persona.name} <span className="text-white/55">· {persona.title}</span></p>
              </div>
            )}
            <div className="bg-hologram-cyan/10 backdrop-blur-md px-5 py-2 rounded-full border border-hologram-cyan/20 self-start">
              <p className="text-hologram-cyan/90 text-xs tracking-[0.2em] font-medium uppercase">
                행성: {planet.name} | 언어: {studyLanguage.label}
              </p>
            </div>
          </div>

          <div className="flex flex-col items-end pointer-events-auto">
            <button
              onClick={handleClose}
              className="px-8 py-3.5 bg-danger/10 border border-danger/20 text-danger hover:bg-danger/20 hover:text-white hover:border-danger/40 transition-all text-sm tracking-[0.2em] rounded-full backdrop-blur-xl font-bold shadow-[0_0_20px_rgba(var(--danger-rgb),0.1)]"
            >
              종료
            </button>
          </div>
        </div>

        {/* 3. 하단 UI (대화창 및 입력 폼) */}
        <div className="alien-hologram__interface relative z-20 w-full p-10 flex flex-col items-center justify-end pointer-events-none gap-6 h-full pb-16">

          {/* Alien Dialogue Box (둥근 유리 패널) */}
          <div className="w-full max-w-4xl flex flex-col gap-4 pointer-events-auto">
            <div className="p-10 bg-white/5 border border-white/10 rounded-[40px] backdrop-blur-2xl shadow-[0_20px_60px_rgba(0,0,0,0.5)] flex flex-col transition-all duration-500">
              <div className="flex items-center gap-3 mb-5">
                <div className="w-2 h-2 rounded-full bg-hologram-cyan shadow-[0_0_8px_var(--accent)] animate-pulse" />
                <p className="text-white/60 text-xs tracking-[0.2em] font-medium uppercase">연결됨</p>
                {inFollowUp && (status === 'questioning' || status === 'answering') && (
                  <span className="ml-auto rounded-full border border-hologram-blue/30 bg-hologram-blue/10 px-4 py-1 text-xs font-medium text-hologram-blue">
                    꼬리 질문 {followUps.length + 1} / {MAX_FOLLOW_UPS}
                  </span>
                )}
              </div>

              {memory && !inFollowUp && (status === 'questioning' || status === 'answering') && (
                <p className="mb-4 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm leading-6 text-white/70">
                  {subject(persona?.name ?? '외계인')} 지난 통화를 기억해요. {memoryDate(memory.date)}에 "{memory.question}" 질문에서 {memory.score}점이었죠. 그때 부족했던 부분을 다시 물어볼게요.
                </p>
              )}
              <p role={status === 'error' ? 'alert' : undefined} className="text-white/95 text-2xl font-normal tracking-wide leading-relaxed">
                {status === 'connecting' && "AI가 학습 기록을 읽고 질문을 만들고 있습니다..."}
                {(status === 'questioning' || status === 'answering') && question}
                {status === 'evaluating' && "답변을 듣고 생각하는 중입니다..."}
                {status === 'finished' && feedback}
                {status === 'error' && errorMessage}
              </p>

              {(status === 'questioning' || status === 'answering') && question && (
                <button
                  type="button"
                  onClick={() => (speaking ? stopSpeaking() : speak(question))}
                  className="mt-6 self-start rounded-full border border-white/10 px-5 py-2 text-xs font-medium tracking-[0.2em] text-white/70 transition hover:border-hologram-cyan/40 hover:text-hologram-cyan"
                >
                  {speaking ? '■ 음성 멈추기' : '▶ 질문 다시 듣기'}
                </button>
              )}
              {(status === 'questioning' || status === 'answering') && question && (
                <KoreanMeaning key={question} text={question} className="mt-3" />
              )}

              {/*[cite: 5] Mastery Score Badge */}
              {status === 'finished' && score > 0 && (
                <div className="mt-8 flex items-center">
                  <div className="bg-hologram-cyan/10 px-6 py-3 border border-hologram-cyan/30 text-hologram-cyan text-sm font-bold tracking-[0.2em] rounded-full flex items-center gap-3">
                    <span>이해도 점수</span>
                    <span className="text-white/45">|</span>
                    <span className="text-lg text-white">{score} <span className="text-hologram-cyan/50 text-sm">/ 5</span></span>
                  </div>
                  {followUps.length > 0 && <span className="ml-4 text-sm text-white/60">꼬리 질문 {followUps.length}개까지 함께 평가했습니다</span>}
                </div>
              )}

              {status === 'finished' && speech && <SpeakingFeedbackPanel feedback={speech} />}
            </div>
          </div>

          {/* User Input Box */}
          {(status === 'questioning' || status === 'answering') && (
            <div className="w-full max-w-4xl flex flex-col pointer-events-auto bg-black/40 p-3 rounded-[32px] border border-white/10 backdrop-blur-2xl transition-all focus-within:border-hologram-cyan/40 focus-within:bg-black/60 shadow-xl">
              <textarea
                value={userAnswer}
                onChange={(e) => {
                  setUserAnswer(e.target.value);
                  if (status === 'questioning') setStatus('answering');
                }}
                placeholder={recorder.state === 'recording'
                  ? '듣고 있습니다... 다 말했으면 녹음 종료를 누르세요.'
                  : recorder.state === 'transcribing'
                    ? '말한 내용을 받아쓰는 중입니다...'
                    : `마이크 버튼을 눌러 ${studyLanguage.label}로 말하거나, 직접 답변을 입력하세요. 받아쓴 내용은 고칠 수 있습니다.`}
                className="w-full h-32 bg-transparent text-white/95 p-6 outline-none resize-none font-normal leading-relaxed placeholder:text-white/35 text-lg custom-scrollbar"
              />
              {recorder.error && <p role="alert" className="px-6 pb-2 text-sm text-danger">{recorder.error}</p>}
              <div className="flex items-center justify-between gap-3 p-2 shrink-0">
                <button
                  type="button"
                  onClick={toggleRecording}
                  disabled={recorder.state === 'transcribing'}
                  aria-pressed={recorder.state === 'recording'}
                  className={`flex items-center gap-3 px-8 py-4 rounded-full border font-bold tracking-[0.2em] text-sm transition-all disabled:cursor-wait disabled:opacity-50 ${recorder.state === 'recording'
                    ? 'border-danger/60 bg-danger/20 text-danger shadow-[0_0_20px_rgba(var(--danger-rgb),0.3)]'
                    : 'border-white/15 bg-white/5 text-white/85 hover:border-hologram-cyan/50 hover:text-white'}`}
                >
                  {recorder.state === 'recording' ? (
                    <>
                      <span className="h-2.5 w-2.5 rounded-full bg-danger animate-pulse" />
                      녹음 종료 {Math.floor(recorder.elapsed / 60)}:{String(recorder.elapsed % 60).padStart(2, '0')}
                    </>
                  ) : recorder.state === 'transcribing' ? '받아쓰는 중...' : '말로 답하기'}
                </button>
                <button
                  onClick={handleSubmit}
                  disabled={!userAnswer.trim() || recorder.state !== 'idle'}
                  className="px-10 py-4 rounded-full bg-hologram-cyan/10 border border-hologram-cyan/30 text-hologram-cyan hover:bg-hologram-cyan/20 hover:border-hologram-cyan/60 hover:text-white transition-all font-bold tracking-[0.2em] text-sm disabled:opacity-30 disabled:hover:bg-hologram-cyan/10 disabled:hover:text-hologram-cyan shadow-[0_0_15px_rgba(var(--accent-rgb),0.1)]"
                >
                  TRANSMIT ANSWER
                </button>
              </div>
            </div>
          )}

          {status === 'error' && activeMoonId && (
            <div className="pointer-events-auto mt-4">
              <button
                onClick={() => errorPhase === 'question' ? retryQuestion() : void retryEvaluation()}
                className="px-12 py-4 rounded-full border border-danger/50 bg-danger/10 text-danger hover:bg-danger/20 tracking-[0.2em] text-sm font-bold"
              >
                다시 시도
              </button>
            </div>
          )}

          {/* Mission Accomplished Button */}
          {status === 'finished' && (
            <div className="pointer-events-auto mt-4">
              <button
                onClick={handleClose}
                className="px-12 py-4 rounded-full bg-hologram-cyan/10 border border-hologram-cyan/30 text-hologram-cyan hover:bg-hologram-cyan hover:text-black transition-all font-bold tracking-[0.2em] text-sm shadow-[0_0_20px_rgba(var(--accent-rgb),0.2)] hover:shadow-[0_0_30px_rgba(var(--accent-rgb),0.5)]"
              >
                통화 마치기
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

