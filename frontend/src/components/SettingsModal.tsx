import { useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { requestErrorMessage } from '../utils/apiError';
import { eventsEnabled, loadMemory, previewEvent, setEventsEnabled, type SpaceEventKind } from '../utils/spaceEvents';

const PREVIEWS: { kind: SpaceEventKind; label: string }[] = [
  { kind: 'comet', label: '혜성' }, { kind: 'blackhole', label: '블랙홀' }, { kind: 'meteor', label: '유성우' }, { kind: 'eclipse', label: '일식' },
];

const RESET_WORD = '초기화';

/** App settings: the sun's name, switching profile, and starting the solar system over. */
export const SettingsModal = ({ onClose }: { onClose: () => void }) => {
  const username = useAppStore(s => s.username);
  const planets = useAppStore(s => s.planets);
  const records = useAppStore(s => s.knowledgeRecords);
  const renameProfile = useAppStore(s => s.renameProfile);
  const switchProfile = useAppStore(s => s.switchProfile);
  const resetUniverse = useAppStore(s => s.resetUniverse);

  const [name, setName] = useState(username ?? '');
  const [nameStatus, setNameStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [confirmText, setConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const [eventsOn, setEventsOn] = useState(eventsEnabled);
  const setActiveEvent = useAppStore(s => s.setActiveEvent);

  const toggleEvents = () => {
    setEventsEnabled(!eventsOn);
    setEventsOn(!eventsOn);
    if (eventsOn) setActiveEvent(null);
  };
  const preview = (kind: SpaceEventKind) => {
    const state = useAppStore.getState();
    const now = Date.now();
    setActiveEvent(previewEvent(kind, {
      records: state.knowledgeRecords, terms: state.terms, planets: state.planets,
      memory: loadMemory(state.profileId ?? '', now), now, rand: Math.random,
    }));
    onClose();
  };

  const moonCount = planets.reduce((sum, planet) => sum + planet.moons.length, 0);
  const isEmpty = planets.length === 0;

  const saveName = async () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === username || busy.current) return;
    busy.current = true;
    setNameStatus('saving');
    setError('');
    try {
      await renameProfile(trimmed);
      setNameStatus('saved');
    } catch (cause) {
      setError(requestErrorMessage(cause, '이름을 바꾸지 못했습니다. 다시 시도해 주세요.'));
      setNameStatus('idle');
    } finally {
      busy.current = false;
    }
  };

  const reset = async () => {
    if (confirmText !== RESET_WORD || busy.current) return;
    busy.current = true;
    setResetting(true);
    setError('');
    try {
      await resetUniverse();
      setConfirmText('');
      onClose();
    } catch (cause) {
      setError(requestErrorMessage(cause, '태양계를 초기화하지 못했습니다. 백엔드 연결을 확인해 주세요.'));
    } finally {
      busy.current = false;
      setResetting(false);
    }
  };

  return (
    <div
      className="absolute inset-0 z-[300] flex items-center justify-center bg-base/70 backdrop-blur-md pointer-events-auto"
      onMouseDown={() => { if (!busy.current) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onMouseDown={e => e.stopPropagation()}
        className="custom-scrollbar max-h-[88vh] w-[min(92vw,34rem)] overflow-y-auto rounded-2xl border border-white/10 bg-panel p-8 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 id="settings-title" className="text-2xl text-white">설정</h2>
          <button onClick={onClose} aria-label="설정 닫기" className="rounded-lg px-2.5 py-1 text-white/45 hover:bg-white/[0.06] hover:text-white">✕</button>
        </div>

        <section className="mt-8">
          <h3 className="text-white">태양 이름</h3>
          <p className="mt-1 text-sm text-white/45">태양계 한가운데 표시되는 내 이름이에요.</p>
          <div className="mt-3 flex gap-2">
            <input
              value={name}
              onChange={e => { setName(e.target.value); setNameStatus('idle'); }}
              onKeyDown={e => { if (e.key === 'Enter') void saveName(); }}
              maxLength={80}
              className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/20 px-3.5 py-2.5 text-white outline-none focus:border-white/30"
            />
            <button
              onClick={() => void saveName()}
              disabled={!name.trim() || name.trim() === username || nameStatus === 'saving'}
              className="rounded-lg border border-white/15 px-4 text-sm text-white/80 transition-colors hover:bg-white/[0.06] disabled:opacity-40"
            >
              {nameStatus === 'saving' ? '저장 중…' : nameStatus === 'saved' ? '저장됨' : '저장'}
            </button>
          </div>
        </section>

        <section className="mt-8 border-t border-white/[0.07] pt-8">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-white">우주 이벤트</h3>
              <p className="mt-1 text-sm leading-6 text-white/45">혜성(돌발 퀴즈), 블랙홀(잊혀가는 기록), 유성우(틀린 문제), 일식(행성 집중)이 가끔 나타나요. 하루 최대 4번.</p>
            </div>
            <button
              role="switch"
              aria-checked={eventsOn}
              onClick={toggleEvents}
              className={`h-7 w-12 shrink-0 rounded-full p-1 transition-colors ${eventsOn ? 'bg-hologram-cyan' : 'bg-white/15'}`}
            >
              <span className={`block h-5 w-5 rounded-full bg-base transition-transform ${eventsOn ? 'translate-x-5' : ''}`} />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm text-white/40">미리 보기</span>
            {PREVIEWS.map(item => (
              <button key={item.kind} onClick={() => preview(item.kind)} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white/75 transition-colors hover:bg-white/[0.06]">{item.label}</button>
            ))}
          </div>
        </section>

        <section className="mt-8 border-t border-white/[0.07] pt-8">
          <h3 className="text-white">프로필 바꾸기</h3>
          <p className="mt-1 text-sm text-white/45">다른 프로필로 옮기거나 새 프로필로 처음부터 시작해요. 지금 태양계는 그대로 남아요.</p>
          <button
            onClick={() => { switchProfile(); onClose(); }}
            className="mt-3 rounded-lg border border-white/15 px-4 py-2.5 text-sm text-white/80 transition-colors hover:bg-white/[0.06]"
          >
            프로필 목록으로
          </button>
        </section>

        <section className="mt-8 rounded-xl border border-danger/25 bg-danger/[0.04] p-5">
          <h3 className="text-danger">태양계 처음부터 다시 만들기</h3>
          {isEmpty ? (
            <p className="mt-1 text-sm text-white/50">지금은 행성이 하나도 없어서 지울 것이 없어요.</p>
          ) : (
            <>
              <p className="mt-1 text-sm leading-6 text-white/60">
                행성 {planets.length}개, 위성 {moonCount}개, 기록 {records.length}개와 복습 기록이 모두 지워져요. 되돌릴 수 없어요. 태양 이름은 남아요.
              </p>
              <label className="mt-4 block text-sm text-white/50" htmlFor="reset-confirm">
                계속하려면 <span className="text-white">{RESET_WORD}</span>를 입력하세요
              </label>
              <div className="mt-2 flex gap-2">
                <input
                  id="reset-confirm"
                  value={confirmText}
                  onChange={e => setConfirmText(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') void reset(); }}
                  disabled={resetting}
                  autoComplete="off"
                  className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/20 px-3.5 py-2.5 text-white outline-none focus:border-danger/50"
                />
                <button
                  onClick={() => void reset()}
                  disabled={confirmText !== RESET_WORD || resetting}
                  className="rounded-lg bg-danger px-4 text-sm font-medium text-black transition-opacity disabled:opacity-30"
                >
                  {resetting ? '지우는 중…' : '모두 지우기'}
                </button>
              </div>
            </>
          )}
        </section>

        {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
      </div>
    </div>
  );
};
