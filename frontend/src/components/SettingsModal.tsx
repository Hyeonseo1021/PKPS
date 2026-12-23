import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { API_BASE } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { eventsEnabled, loadMemory, missesFromItems, previewEvent, setEventsEnabled, type SpaceEventKind } from '../utils/spaceEvents';

/** Read the clock from a click handler (kept outside the component for the React Compiler). */
const currentTime = () => Date.now();

const PREVIEWS: { kind: SpaceEventKind; label: string }[] = [
  { kind: 'comet', label: '혜성' }, { kind: 'blackhole', label: '블랙홀' }, { kind: 'meteor', label: '유성우' }, { kind: 'eclipse', label: '일식' },
];

const RESET_WORD = '초기화';

interface ReminderState { supported: boolean; enabled: boolean; time: string; snapshotAt: string | null }

interface LlmStatus { provider: 'lmstudio' | 'claude'; model: string; ready: boolean; problem: string | null }
interface ServiceStatus { database: boolean; llm: LlmStatus; grading: LlmStatus | null; embedding: string | null; speech: { model: string; loaded: boolean } }

const PROVIDER_NAME = { lmstudio: 'LM Studio', claude: 'Claude API' } as const;

const StatusRow = ({ label, ok, detail }: { label: string; ok: boolean | null; detail: string }) => (
  <div className="flex items-baseline gap-3 py-1.5">
    <span className={`h-2 w-2 shrink-0 translate-y-[-1px] rounded-full ${ok === null ? 'bg-white/25' : ok ? 'bg-success' : 'bg-danger'}`} />
    <span className="w-20 shrink-0 text-white/72">{label}</span>
    <span className="min-w-0 break-words text-white/90">{detail}</span>
  </div>
);

interface BackupStatus { folder: string; keep: number; latest: string | null; latestAt: string | null }

const formatWhen = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** App settings: the sun's name, backups, switching profile, and starting the solar system over. */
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
    const now = currentTime();
    setActiveEvent(previewEvent(kind, {
      records: state.knowledgeRecords, terms: state.terms, planets: state.planets,
      memory: { ...loadMemory(state.profileId ?? '', now), misses: missesFromItems(state.knowledgeRecords, state.terms) }, now, rand: Math.random,
    }));
    onClose();
  };

  const fetchPlanets = useAppStore(s => s.fetchPlanets);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const fetchTerms = useAppStore(s => s.fetchTerms);
  const loadProfiles = useAppStore(s => s.loadProfiles);
  const [backup, setBackup] = useState<BackupStatus | null>(null);
  const [backupBusy, setBackupBusy] = useState<'' | 'download' | 'restore'>('');
  const [backupNote, setBackupNote] = useState('');
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const [services, setServices] = useState<ServiceStatus | null | 'failed'>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE}/status/`, { signal: controller.signal })
      .then(res => readApiResponse<ServiceStatus>(res, ''))
      .then(setServices)
      .catch(() => { if (!controller.signal.aborted) setServices('failed'); });
    return () => controller.abort();
  }, []);

  // Daily review reminder (a Windows scheduled task; see reminder.ps1).
  const [reminder, setReminder] = useState<ReminderState | null>(null);
  const [reminderTime, setReminderTime] = useState('20:00');
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderNote, setReminderNote] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE}/reminder/`, { signal: controller.signal })
      .then(res => readApiResponse<ReminderState>(res, ''))
      .then(state => { setReminder(state); setReminderTime(state.time); })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  const saveReminder = async (enabled: boolean, time: string) => {
    if (reminderBusy) return;
    setReminderBusy(true);
    setReminderNote('');
    try {
      const res = await fetch(`${API_BASE}/reminder/`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled, time }),
      });
      const state = await readApiResponse<ReminderState>(res, '알림 설정을 바꾸지 못했습니다.');
      setReminder(state);
      setReminderTime(state.time);
      setReminderNote(state.enabled ? `매일 ${state.time}에 알려 드릴게요. 앱이 꺼져 있어도 와요.` : '알림을 껐어요.');
    } catch (cause) {
      setReminderNote(requestErrorMessage(cause, '알림 설정을 바꾸지 못했습니다. 백엔드 연결을 확인해 주세요.'));
    } finally {
      setReminderBusy(false);
    }
  };
  const testReminder = async () => {
    setReminderNote('');
    try {
      await readApiResponse(await fetch(`${API_BASE}/reminder/test`, { method: 'POST' }), '알림을 띄우지 못했습니다.');
      setReminderNote('알림을 띄웠어요. 몇 초 안에 화면 오른쪽 아래에 나타나요.');
    } catch (cause) {
      setReminderNote(requestErrorMessage(cause, '알림을 띄우지 못했습니다. 백엔드 연결을 확인해 주세요.'));
    }
  };

  const loadBackupStatus = () => fetch(`${API_BASE}/backup/status`)
    .then(res => readApiResponse<BackupStatus>(res, ''))
    .then(setBackup)
    .catch(() => setBackup(null));
  useEffect(() => { void loadBackupStatus(); }, []);

  const downloadBackup = async () => {
    if (busy.current) return;
    busy.current = true;
    setBackupBusy('download');
    setError('');
    try {
      const res = await fetch(`${API_BASE}/backup/export`);
      if (!res.ok) await readApiResponse(res, '백업 파일을 만들지 못했습니다.');
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'pkps-backup.zip';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setBackupNote(`${name}을(를) 내려받았어요.`);
    } catch (cause) {
      setError(requestErrorMessage(cause, '백업 파일을 만들지 못했습니다. 백엔드 연결을 확인해 주세요.'));
    } finally {
      busy.current = false;
      setBackupBusy('');
    }
  };

  const restoreBackup = async () => {
    if (!restoreFile || busy.current) return;
    busy.current = true;
    setBackupBusy('restore');
    setError('');
    try {
      const form = new FormData();
      form.append('file', restoreFile);
      const res = await fetch(`${API_BASE}/backup/import`, { method: 'POST', body: form });
      const result = await readApiResponse<{ restored: { profiles: number; records: number }; safetyBackup: string }>(res, '백업을 되살리지 못했습니다.');
      setRestoreFile(null);
      setBackupNote(`프로필 ${result.restored.profiles}개, 기록 ${result.restored.records}개를 되살렸어요. 되살리기 전 상태는 ${result.safetyBackup}에 남겨 뒀어요.`);
      await loadProfiles();
      await Promise.all([fetchPlanets(), fetchRecords(), fetchTerms()]);
      const store = useAppStore.getState();
      void store.fetchConceptGraph(); void store.fetchCapsules(); void store.fetchStudyStats();
      void loadBackupStatus();
    } catch (cause) {
      setError(requestErrorMessage(cause, '백업을 되살리지 못했습니다. 백엔드 연결을 확인해 주세요.'));
    } finally {
      busy.current = false;
      setBackupBusy('');
    }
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
          <button onClick={onClose} aria-label="설정 닫기" className="rounded-lg px-2.5 py-1 text-white/65 hover:bg-white/[0.06] hover:text-white">✕</button>
        </div>

        <section className="mt-8">
          <h3 className="text-white">태양 이름</h3>
          <p className="mt-1 text-sm text-white/65">태양계 한가운데 표시되는 내 이름이에요.</p>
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
              className="rounded-lg border border-white/15 px-4 text-sm text-white/90 transition-colors hover:bg-white/[0.06] disabled:opacity-40"
            >
              {nameStatus === 'saving' ? '저장 중…' : nameStatus === 'saved' ? '저장됨' : '저장'}
            </button>
          </div>
        </section>

        <section className="mt-8 border-t border-white/[0.07] pt-8">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-white">우주 이벤트</h3>
              <p className="mt-1 text-sm leading-6 text-white/65">혜성(돌발 퀴즈), 블랙홀(잊혀가는 기록), 유성우(틀린 문제), 일식(행성 집중)이 가끔 나타나요. 하루 최대 4번.</p>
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
            <span className="text-sm text-white/60">미리 보기</span>
            {PREVIEWS.map(item => (
              <button key={item.kind} onClick={() => preview(item.kind)} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white/88 transition-colors hover:bg-white/[0.06]">{item.label}</button>
            ))}
          </div>
        </section>

        {reminder?.supported && (
          <section className="mt-8 border-t border-white/[0.07] pt-8">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-white">복습 알림</h3>
                <p className="mt-1 text-sm leading-6 text-white/65">정한 시각에 오늘 복습할 기록·용어 수를 Windows 알림으로 알려 줘요. 앱이 꺼져 있어도 오고, 복습할 게 없으면 조용히 넘어가요.</p>
              </div>
              <button
                role="switch"
                aria-checked={reminder.enabled}
                aria-label="복습 알림"
                disabled={reminderBusy}
                onClick={() => void saveReminder(!reminder.enabled, reminderTime)}
                className={`h-7 w-12 shrink-0 rounded-full p-1 transition-colors disabled:opacity-50 ${reminder.enabled ? 'bg-hologram-cyan' : 'bg-white/15'}`}
              >
                <span className={`block h-5 w-5 rounded-full bg-base transition-transform ${reminder.enabled ? 'translate-x-5' : ''}`} />
              </button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="text-sm text-white/60" htmlFor="reminder-time">시각</label>
              <input
                id="reminder-time"
                type="time"
                value={reminderTime}
                onChange={event => setReminderTime(event.target.value)}
                className="rounded-lg border border-white/15 bg-transparent px-3 py-1.5 text-sm text-white [color-scheme:dark]"
              />
              {reminder.enabled && reminderTime !== reminder.time && /^\d{2}:\d{2}$/.test(reminderTime) && (
                <button onClick={() => void saveReminder(true, reminderTime)} disabled={reminderBusy} className="rounded-lg bg-hologram-cyan px-3 py-1.5 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-40">시각 바꾸기</button>
              )}
              <button onClick={() => void testReminder()} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white/88 transition-colors hover:bg-white/[0.06]">알림 미리 보기</button>
            </div>
            {reminderNote && <p className="mt-2 text-sm text-white/72">{reminderNote}</p>}
          </section>
        )}

        <section className="mt-8 border-t border-white/[0.07] pt-8">
          <h3 className="text-white">연결 상태</h3>
          <div className="mt-3 text-sm">
            {services === null && <p className="text-white/60">확인하는 중…</p>}
            {services === 'failed' && <StatusRow label="백엔드" ok={false} detail="연결할 수 없어요. start-dev.bat으로 다시 켜 보세요." />}
            {services && services !== 'failed' && (
              <>
                <StatusRow label="데이터베이스" ok={services.database} detail={services.database ? 'Neo4j 연결됨' : 'Docker Desktop이 켜져 있는지 확인해 주세요.'} />
                <StatusRow label="AI" ok={services.llm.ready} detail={`${PROVIDER_NAME[services.llm.provider]} · ${services.llm.model}${services.llm.problem ? ` — ${services.llm.problem}` : ''}`} />
                {services.grading && (
                  <StatusRow label="채점 AI" ok={services.grading.ready} detail={`${PROVIDER_NAME[services.grading.provider]} · ${services.grading.model}${services.grading.problem ? ` — ${services.grading.problem}` : ''}`} />
                )}
                <StatusRow label="뜻 검색" ok={services.embedding !== null} detail={services.embedding ?? '임베딩 모델이 없어 겹치는 단어로 찾아요.'} />
                <StatusRow label="받아쓰기" ok={null} detail={`Whisper ${services.speech.model}${services.speech.loaded ? ' · 준비됨' : ' · 처음 말할 때 불러와요'}`} />
              </>
            )}
            <p className="mt-2 text-xs leading-5 text-white/55">AI 공급자는 backend/.env의 LLM_PROVIDER(lmstudio, claude)와 LLM_GRADING_PROVIDER로 바꿔요.</p>
          </div>
        </section>

        <section className="mt-8 border-t border-white/[0.07] pt-8">
          <h3 className="text-white">백업</h3>
          <p className="mt-1 text-sm leading-6 text-white/65">
            모든 프로필의 행성, 기록, 용어장, 학습 기록과 노트 이미지를 zip 하나로 저장해요.
            {backup && backup.keep > 0 && <> 하루 한 번 자동으로 저장하고 최근 {backup.keep}개를 남겨요.</>}
          </p>
          {backup && (
            <p className="mt-2 break-all text-xs leading-5 text-white/55">
              {backup.latestAt ? `마지막 자동 백업 ${formatWhen(backup.latestAt)} · ` : '아직 자동 백업이 없어요 · '}{backup.folder}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              onClick={() => void downloadBackup()}
              disabled={backupBusy !== ''}
              className="rounded-lg border border-white/15 px-4 py-2.5 text-sm text-white/90 transition-colors hover:bg-white/[0.06] disabled:opacity-40"
            >
              {backupBusy === 'download' ? '만드는 중…' : '백업 파일 받기'}
            </button>
            <button
              onClick={() => fileInput.current?.click()}
              disabled={backupBusy !== ''}
              className="rounded-lg border border-white/15 px-4 py-2.5 text-sm text-white/90 transition-colors hover:bg-white/[0.06] disabled:opacity-40"
            >
              백업에서 되살리기
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={e => { setRestoreFile(e.target.files?.[0] ?? null); setBackupNote(''); e.target.value = ''; }}
            />
          </div>
          {restoreFile && (
            <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-4">
              <p className="text-sm leading-6 text-white/85">
                <span className="text-white">{restoreFile.name}</span>의 프로필로 되돌려요. 같은 프로필은 지금 내용이 백업 내용으로 바뀌고, 백업에 없는 프로필은 그대로 남아요. 되살리기 전 상태도 자동으로 저장해 둬요.
              </p>
              <div className="mt-3 flex gap-2">
                <button onClick={() => void restoreBackup()} disabled={backupBusy !== ''} className="rounded-lg bg-hologram-cyan px-4 py-2 text-sm font-medium text-black disabled:opacity-40">
                  {backupBusy === 'restore' ? '되살리는 중…' : '되살리기'}
                </button>
                <button onClick={() => setRestoreFile(null)} disabled={backupBusy !== ''} className="rounded-lg px-4 py-2 text-sm text-white/72 hover:bg-white/[0.06]">취소</button>
              </div>
            </div>
          )}
          {backupNote && <p className="mt-3 text-sm text-success">{backupNote}</p>}
        </section>

        <section className="mt-8 border-t border-white/[0.07] pt-8">
          <h3 className="text-white">프로필 바꾸기</h3>
          <p className="mt-1 text-sm text-white/65">다른 프로필로 옮기거나 새 프로필로 처음부터 시작해요. 지금 태양계는 그대로 남아요.</p>
          <button
            onClick={() => { switchProfile(); onClose(); }}
            className="mt-3 rounded-lg border border-white/15 px-4 py-2.5 text-sm text-white/90 transition-colors hover:bg-white/[0.06]"
          >
            프로필 목록으로
          </button>
        </section>

        <section className="mt-8 rounded-xl border border-danger/25 bg-danger/[0.04] p-5">
          <h3 className="text-danger">태양계 처음부터 다시 만들기</h3>
          {isEmpty ? (
            <p className="mt-1 text-sm text-white/70">지금은 행성이 하나도 없어서 지울 것이 없어요.</p>
          ) : (
            <>
              <p className="mt-1 text-sm leading-6 text-white/78">
                행성 {planets.length}개, 위성 {moonCount}개, 기록 {records.length}개와 복습 기록이 모두 지워져요. 위의 백업 파일이 없으면 되돌릴 수 없어요. 태양 이름은 남아요.
              </p>
              <label className="mt-4 block text-sm text-white/70" htmlFor="reset-confirm">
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
