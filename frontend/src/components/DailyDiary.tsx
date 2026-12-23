import { useCallback, useState, useEffect } from 'react';
import { useAppStore } from '../store/appStore';
import { ApiRequestError, readApiResponse, requestErrorMessage } from '../utils/apiError';
import { API_BASE } from '../utils/api';

export const DailyDiary = () => {
  const isDiaryOpen = useAppStore(s => s.isDiaryOpen);
  return isDiaryOpen ? <DailyDiaryContent /> : null;
};

const DailyDiaryContent = () => {
  const setDiaryOpen = useAppStore(s => s.setDiaryOpen);
  const selectedMoonId = useAppStore(s => s.selectedMoonId);
  const profileId = useAppStore(s => s.profileId);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  const planets = useAppStore(s => s.planets);
  const records = useAppStore(s => s.knowledgeRecords);
  const dataLoadError = useAppStore(s => s.planetsLoadError || s.recordsLoadError);

  // Memos are not used for recall, so a moon with only memos has nothing to train on.
  const recordedMoonIds = new Set(records.filter(record => record.sourceType !== 'Memo').map(record => record.moonId));
  const trainingMoons = planets.flatMap(planet => planet.moons.map(moon => ({ id: moon.id, name: moon.name, planetName: planet.name })))
    .filter(moon => recordedMoonIds.has(moon.id));
  const [trainingMoonId, setTrainingMoonId] = useState(selectedMoonId ?? '');
  const targetMoonId = trainingMoons.some(moon => moon.id === trainingMoonId)
    ? trainingMoonId
    : trainingMoons[0]?.id ?? '';

  const [status, setStatus] = useState<'idle' | 'writing' | 'evaluating' | 'results' | 'error'>('idle');
  const [topic, setTopic] = useState('');
  const [moonId, setMoonId] = useState('');
  const [recordId, setRecordId] = useState('');
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState<{ remembered: string[], missed: string[] } | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [errorPhase, setErrorPhase] = useState<'start' | 'evaluate'>('start');

  const [timeLeft, setTimeLeft] = useState(180); // 3 minutes

  // Format time
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const startChallenge = async () => {
    if (!targetMoonId) {
      setErrorMessage('학습 기록이 있는 위성을 먼저 추가해 주세요.');
      setErrorPhase('start');
      setStatus('error');
      return;
    }
    setErrorMessage('');
    setStatus('evaluating');
    try {
      const res = await fetch(`${API_BASE}/missions/blank-sheet/moon/${encodeURIComponent(targetMoonId)}`, { headers: { 'X-Profile-Id': profileId ?? '' } });
      const data = await readApiResponse<{ moon_id?: unknown; record_id?: unknown; topic_name?: unknown }>(res, '훈련 주제를 가져오지 못했습니다. 다시 시도해 주세요.');
      if (typeof data.moon_id !== 'string' || typeof data.record_id !== 'string' || !data.record_id || typeof data.topic_name !== 'string' || !data.topic_name.trim()) {
        throw new ApiRequestError('훈련 주제 응답이 올바르지 않습니다. 다시 시도해 주세요.');
      }
      setMoonId(data.moon_id);
      setRecordId(data.record_id);
      setTopic(data.topic_name);
      setText('');
      setStatus('writing');
      setTimeLeft(180);

    } catch (e) {
      console.error(e);
      setErrorMessage(requestErrorMessage(e, '훈련 주제를 가져오지 못했습니다. 백엔드 연결을 확인해 주세요.'));
      setErrorPhase('start');
      setStatus('error');
    }
  };

  const handleSubmit = useCallback(async () => {
    if (!text.trim()) return;
    setErrorMessage('');
    setStatus('evaluating');
    try {
      const res = await fetch(`${API_BASE}/missions/blank-sheet/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId ?? '' },
        body: JSON.stringify({ moonId, recordId, userAnswer: text })
      });
      const data = await readApiResponse<{ remembered?: unknown; missed?: unknown }>(res, '분석 결과를 가져오지 못했습니다. 다시 시도해 주세요.');
      const remembered = data.remembered;
      const missed = data.missed;
      if (!Array.isArray(remembered) || !remembered.every(item => typeof item === 'string') ||
          !Array.isArray(missed) || !missed.every(item => typeof item === 'string')) {
        throw new ApiRequestError('AI 분석 결과가 올바르지 않습니다. 다시 시도해 주세요.');
      }
      setFeedback({ remembered, missed });
      // The backend counted this recall toward the record's understanding and today's history.
      void Promise.all([fetchRecords(), fetchStudyStats()]);
      setStatus('results');
    } catch (e) {
      console.error(e);
      setErrorMessage(requestErrorMessage(e, '분석 중 오류가 발생했습니다. 백엔드와 AI 서버 연결을 확인해 주세요.'));
      setErrorPhase('evaluate');
      setStatus('error');
    }
  }, [moonId, recordId, profileId, text, setErrorMessage, setStatus, setFeedback, setErrorPhase, fetchRecords, fetchStudyStats]);

  useEffect(() => {
    if (status !== 'writing') return;
    const interval = window.setInterval(() => setTimeLeft(left => Math.max(left - 1, 0)), 1000);
    return () => window.clearInterval(interval);
  }, [status]);

  useEffect(() => {
    if (status !== 'writing' || timeLeft !== 0 || !text.trim()) return;
    const timeout = window.setTimeout(() => void handleSubmit(), 0);
    return () => window.clearTimeout(timeout);
  }, [status, timeLeft, text, handleSubmit]);

  return (
    <div className="fixed inset-0 z-[600] flex items-center justify-center pointer-events-auto bg-base/95 backdrop-blur-2xl w-screen h-screen">
      <div className="absolute inset-0 pointer-events-none z-40 bg-[linear-gradient(rgba(var(--accent-rgb),0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(var(--accent-rgb),0.03)_1px,transparent_1px)] bg-[length:40px_4px,40px_100%] opacity-60 mix-blend-screen" />

      <div className="w-screen h-screen flex flex-col relative z-50 overflow-hidden">

        {/* Header */}
        <div className="flex justify-between items-center p-8 border-b border-white/5 shrink-0">
          <div className="flex items-center gap-4">
            <span className="hidden" />
            <h2 className="text-2xl text-white">백지 회상</h2>
          </div>
          <button onClick={() => setDiaryOpen(false)} className="text-white/72 hover:text-white transition px-4 py-2 text-sm">
            닫기
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 max-w-5xl w-full mx-auto p-12 flex flex-col overflow-y-auto">
          {status === 'idle' && (
            <div className="flex-1 flex flex-col items-center justify-center text-center">
              <h3 className="note-serif text-5xl text-white mb-6">기억나는 만큼 써 보세요</h3>
              <label htmlFor="training-moon" className="mb-3 text-sm tracking-[0.14em] text-white/80">복습할 위성</label>
              <select id="training-moon" value={targetMoonId} onChange={event => setTrainingMoonId(event.target.value)} disabled={trainingMoons.length === 0} className="mb-5 w-full max-w-md rounded-xl border border-hologram-cyan/40 bg-[#101d24] px-5 py-3 text-white outline-none focus:border-hologram-cyan disabled:opacity-50">
                {trainingMoons.length === 0 && <option value="">선택할 수 있는 위성이 없습니다</option>}
                {trainingMoons.map(moon => <option key={moon.id} value={moon.id}>{moon.planetName} · {moon.name}</option>)}
              </select>
              {dataLoadError && <p role="alert" className="mb-5 text-sm text-danger">학습 데이터를 불러오지 못했습니다. 연결을 확인하고 다시 열어 주세요.</p>}
              {!dataLoadError && trainingMoons.length === 0 && <p className="mb-5 text-sm text-white/70">위성에 학습 기록을 작성하면 훈련을 시작할 수 있습니다.</p>}
              <button onClick={() => void startChallenge()} disabled={!targetMoonId || dataLoadError} className="px-12 py-5 bg-hologram-cyan/10 border border-hologram-cyan text-hologram-cyan hover:bg-hologram-cyan hover:text-black tracking-[0.3em] text-lg font-bold transition-all shadow-[0_0_30px_rgba(var(--accent-rgb),0.2)] disabled:cursor-not-allowed disabled:opacity-40">
                훈련 시작
              </button>
            </div>
          )}

          {status === 'writing' && (
            <div className="flex-1 flex flex-col h-full animate-fade-in">
              <div className="flex justify-between items-end mb-8">
                <div>
                  <div className="text-hologram-cyan/50 text-sm tracking-widest mb-2">주제</div>
                  <h3 className="text-5xl text-white font-bold tracking-tight">{topic}</h3>
                </div>
                <div className={`text-4xl font-mono tracking-widest ${timeLeft < 30 ? 'text-danger animate-pulse' : 'text-hologram-cyan'}`}>
                  {formatTime(timeLeft)}
                </div>
              </div>
              <p className="text-white/60 text-lg font-normal mb-8">3분 동안 주어진 주제에 대해 기억나는 모든 것을 머릿속에서 끄집어내어 작성하세요.</p>

              <textarea
                autoFocus
                value={text}
                onChange={e => setText(e.target.value)}
                placeholder="여기에 생각나는 모든 것을 쏟아내세요..."
                className="flex-1 w-full bg-transparent border-none text-white/95 text-xl font-normal leading-loose outline-none resize-none custom-scrollbar mb-8"
              />

              <div className="mt-auto flex justify-end shrink-0">
                <button onClick={handleSubmit} className="px-10 py-4 bg-hologram-cyan text-black font-bold tracking-[0.2em] hover:bg-white transition-colors text-lg">
                  스캔 및 분석 시작
                </button>
              </div>
            </div>
          )}

          {status === 'evaluating' && (
            <div className="flex-1 flex flex-col items-center justify-center">
              <div className="w-16 h-16 border-4 border-hologram-cyan/20 border-t-hologram-cyan rounded-full animate-spin mb-6" />
              <p className="text-hologram-cyan tracking-widest animate-pulse">지식 스캔 및 대조 분석 중...</p>
            </div>
          )}

          {status === 'error' && (
            <div className="flex-1 flex flex-col items-center justify-center text-center" role="alert">
              <h3 className="text-3xl text-danger mb-5">분석을 완료하지 못했습니다</h3>
              <p className="text-white/85 max-w-xl mb-8">{errorMessage}</p>
              {targetMoonId && (
                <button
                  onClick={() => errorPhase === 'start' ? void startChallenge() : void handleSubmit()}
                  className="px-10 py-4 border border-danger/50 text-danger hover:bg-danger/20 tracking-[0.2em]"
                >
                  다시 시도
                </button>
              )}
              {errorPhase === 'start' && <button onClick={() => setStatus('idle')} className="mt-4 text-sm text-white/70 hover:text-white">위성 다시 선택</button>}
            </div>
          )}

          {status === 'results' && feedback && (
            <div className="flex-1 flex flex-col animate-fade-in">
              <div className="text-center mb-12">
                <h3 className="text-4xl text-white font-bold tracking-[0.2em] mb-4">분석 완료</h3>
                <p className="text-hologram-cyan/70 tracking-widest text-xl">주제: {topic}</p>
              </div>

              <div className="grid grid-cols-2 gap-10 flex-1">
                {/* Remembered */}
                <div className="bg-[#0f1a15] border border-success/30 p-8 rounded-xl flex flex-col">
                  <h4 className="text-success font-normal tracking-[0.2em] mb-6 flex items-center gap-3 text-xl ">
                    <span className="w-2 h-2 bg-success rounded-full animate-pulse shadow-[0_0_10px_var(--success)]"></span> 잘 기억한 개념
                  </h4>
                  <ul className="flex-1 overflow-y-auto custom-scrollbar flex flex-col gap-5 pr-2">
                    {feedback.remembered.map((item, i) => (
                      <li key={i} className="text-green-100/80 text-lg font-normal leading-relaxed border-b border-success/10 pb-4">{item}</li>
                    ))}
                    {feedback.remembered.length === 0 && (
                      <li className="text-success/40 text-lg italic font-normal">기록된 내용이 없습니다.</li>
                    )}
                  </ul>
                </div>

                {/* Missed */}
                <div className="bg-[#1a0f0f] border border-danger/30 p-8 rounded-xl flex flex-col">
                  <h4 className="text-danger font-normal tracking-[0.2em] mb-6 flex items-center gap-3 text-xl ">
                    <span className="w-2 h-2 bg-danger rounded-full shadow-[0_0_10px_#f87171]"></span> 놓치거나 틀린 개념
                  </h4>
                  <ul className="flex-1 overflow-y-auto custom-scrollbar flex flex-col gap-5 pr-2">
                    {feedback.missed.map((item, i) => (
                      <li key={i} className="text-danger/80 text-lg font-normal leading-relaxed border-b border-danger/10 pb-4">{item}</li>
                    ))}
                    {feedback.missed.length === 0 && (
                      <li className="text-danger/40 text-lg italic font-normal">놓친 개념이 없습니다! 완벽합니다!</li>
                    )}
                  </ul>
                </div>
              </div>

              <div className="mt-12 flex justify-center shrink-0">
                <button onClick={() => setStatus('idle')} className="px-12 py-4 border border-hologram-cyan/50 text-hologram-cyan hover:bg-hologram-cyan hover:text-black tracking-[0.2em] transition-all font-bold text-lg">
                  새로운 훈련 시작
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
