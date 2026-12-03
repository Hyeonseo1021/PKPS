import { useState, useEffect, useRef } from 'react';
import { useAppStore, type Planet } from '../store/appStore';
import { ApiRequestError, readApiResponse, requestErrorMessage } from '../utils/apiError';
import { HologramAlien } from './HologramAlien';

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
  const setAlienEncounterPlanetId = useAppStore(s => s.setAlienEncounterPlanetId);
  const setAlienEncounterMoonId = useAppStore(s => s.setAlienEncounterMoonId);
  const setAlienEncounterRecordId = useAppStore(s => s.setAlienEncounterRecordId);
  const profileId = useAppStore(s => s.profileId);
  const fetchRecords = useAppStore(s => s.fetchRecords);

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

  useEffect(() => {
    if (activeMoonId) {
      let cancelled = false;
      let timer: number | undefined;
      const controller = new AbortController();
      // Fetch mission question using the specific moon/record ID[cite: 5]
      const params = new URLSearchParams({ moon_id: activeMoonId });
      if (requestedRecordId) params.set('record_id', requestedRecordId);
      fetch(`http://localhost:8001/api/missions/daily?${params}`, {
        headers: { 'X-Profile-Id': profileId ?? '' }, signal: controller.signal
      })
        .then(res => readApiResponse<{ question?: unknown; record_id?: unknown }>(res, '질문을 가져오지 못했습니다. 다시 시도해 주세요.'))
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

  const handleSubmit = async () => {
    if (!userAnswer.trim() || !activeMoonId || !recordId || evaluationInFlight.current) return;
    evaluationInFlight.current = true;
    setStatus('evaluating');
    try {
      const res = await fetch('http://localhost:8001/api/missions/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId ?? '' },
        body: JSON.stringify({ moonId: activeMoonId, recordId, question, userAnswer })
      });
      const data = await readApiResponse<{ aiFeedback?: unknown; masteryScore?: unknown }>(res, '평가 결과를 가져오지 못했습니다. 다시 시도해 주세요.');
      if (typeof data.aiFeedback !== 'string' || !data.aiFeedback.trim() || typeof data.masteryScore !== 'number' || data.masteryScore < 1 || data.masteryScore > 5) {
        throw new ApiRequestError('AI 평가 결과가 올바르지 않습니다. 다시 시도해 주세요.');
      }
      setFeedback(data.aiFeedback);
      setScore(data.masteryScore);
      await fetchRecords();
      setStatus('finished');
    } catch (e) {
      console.error(e);
      setErrorMessage(requestErrorMessage(e, '평가 중 오류가 발생했습니다. 백엔드와 AI 서버 연결을 확인해 주세요.'));
      setErrorPhase('evaluation');
      setStatus('error');
    } finally {
      evaluationInFlight.current = false;
    }
  };

  const handleClose = () => {
    setAlienEncounterPlanetId(null);
    setAlienEncounterMoonId(null);
    setAlienEncounterRecordId(null);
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
    <div className="fixed inset-0 z-[10000] flex pointer-events-auto bg-[#030508] font-sans">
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
              <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444] animate-pulse shadow-[0_0_12px_rgba(239,68,68,0.9)]" />
              <span className="text-white/90 tracking-[0.2em] text-[11px] font-medium pt-px uppercase">LIVE SECURE SIGNAL</span>
            </div>
            <div className="bg-[#00e5ff]/10 backdrop-blur-md px-5 py-2 rounded-full border border-[#00e5ff]/20 self-start">
              <p className="text-[#00e5ff]/90 text-[10px] tracking-[0.2em] font-medium uppercase">
                TARGET: {planet.name} NATIVE
              </p>
            </div>
          </div>

          <div className="flex flex-col items-end pointer-events-auto">
            <button
              onClick={handleClose}
              className="px-8 py-3.5 bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 hover:text-white hover:border-red-500/40 transition-all text-[11px] tracking-[0.2em] rounded-full backdrop-blur-xl font-bold shadow-[0_0_20px_rgba(239,68,68,0.1)]"
            >
              END CALL
            </button>
          </div>
        </div>

        {/* 3. 하단 UI (대화창 및 입력 폼) */}
        <div className="alien-hologram__interface relative z-20 w-full p-10 flex flex-col items-center justify-end pointer-events-none gap-6 h-full pb-16">

          {/* Alien Dialogue Box (둥근 유리 패널) */}
          <div className="w-full max-w-4xl flex flex-col gap-4 pointer-events-auto">
            <div className="p-10 bg-white/5 border border-white/10 rounded-[40px] backdrop-blur-2xl shadow-[0_20px_60px_rgba(0,0,0,0.5)] flex flex-col transition-all duration-500">
              <div className="flex items-center gap-3 mb-5">
                <div className="w-2 h-2 rounded-full bg-[#00e5ff] shadow-[0_0_8px_#00e5ff] animate-pulse" />
                <p className="text-white/40 text-[10px] tracking-[0.2em] font-medium uppercase">NATIVE TRANSMISSION</p>
              </div>

              <p role={status === 'error' ? 'alert' : undefined} className="text-white/90 text-2xl font-light tracking-wide leading-relaxed">
                {status === 'connecting' && "AI가 학습 기록을 읽고 질문을 만들고 있습니다..."}
                {(status === 'questioning' || status === 'answering') && question}
                {status === 'evaluating' && "답변을 분석 중입니다..."}
                {status === 'finished' && feedback}
                {status === 'error' && errorMessage}
              </p>

              {/*[cite: 5] Mastery Score Badge */}
              {status === 'finished' && score > 0 && (
                <div className="mt-8 flex items-center">
                  <div className="bg-[#00e5ff]/10 px-6 py-3 border border-[#00e5ff]/30 text-[#00e5ff] text-[11px] font-bold tracking-[0.2em] rounded-full flex items-center gap-3">
                    <span>MASTERY SCORE</span>
                    <span className="text-white/30">|</span>
                    <span className="text-lg text-white">{score} <span className="text-[#00e5ff]/50 text-sm">/ 5</span></span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* User Input Box */}
          {(status === 'questioning' || status === 'answering') && (
            <div className="w-full max-w-4xl flex flex-col pointer-events-auto bg-black/40 p-3 rounded-[32px] border border-white/10 backdrop-blur-2xl transition-all focus-within:border-[#00e5ff]/40 focus-within:bg-black/60 shadow-xl">
              <textarea
                value={userAnswer}
                onChange={(e) => {
                  setUserAnswer(e.target.value);
                  if (status === 'questioning') setStatus('answering');
                }}
                placeholder="외계인이 이해할 수 있도록 명확하고 쉬운 언어로 답변을 작성하세요..."
                className="w-full h-32 bg-transparent text-white/90 p-6 outline-none resize-none font-light leading-relaxed placeholder:text-white/20 text-lg custom-scrollbar"
              />
              <div className="flex justify-end p-2 shrink-0">
                <button
                  onClick={handleSubmit}
                  disabled={!userAnswer.trim()}
                  className="px-10 py-4 rounded-full bg-[#00e5ff]/10 border border-[#00e5ff]/30 text-[#00e5ff] hover:bg-[#00e5ff]/20 hover:border-[#00e5ff]/60 hover:text-white transition-all font-bold tracking-[0.2em] text-[11px] disabled:opacity-30 disabled:hover:bg-[#00e5ff]/10 disabled:hover:text-[#00e5ff] shadow-[0_0_15px_rgba(0,229,255,0.1)]"
                >
                  TRANSMIT ANSWER
                </button>
              </div>
            </div>
          )}

          {status === 'error' && activeMoonId && (
            <div className="pointer-events-auto mt-4">
              <button
                onClick={() => errorPhase === 'question' ? retryQuestion() : void handleSubmit()}
                className="px-12 py-4 rounded-full border border-red-400/50 bg-red-500/10 text-red-200 hover:bg-red-500/20 tracking-[0.2em] text-[11px] font-bold"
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
                className="px-12 py-4 rounded-full bg-[#00e5ff]/10 border border-[#00e5ff]/30 text-[#00e5ff] hover:bg-[#00e5ff] hover:text-black transition-all font-bold tracking-[0.2em] text-[11px] shadow-[0_0_20px_rgba(0,229,255,0.2)] hover:shadow-[0_0_30px_rgba(0,229,255,0.5)]"
              >
                MISSION ACCOMPLISHED
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
