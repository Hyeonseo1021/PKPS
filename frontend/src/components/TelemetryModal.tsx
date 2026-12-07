import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { buildTelemetry } from '../utils/telemetry';

interface Props {
  onClose: () => void;
}

const formatAverage = (value: number | null) => value === null ? '—' : `${value}%`;

export const TelemetryModal = ({ onClose }: Props) => {
  const username = useAppStore(state => state.username);
  const planets = useAppStore(state => state.planets);
  const records = useAppStore(state => state.knowledgeRecords);
  const dataLoadError = useAppStore(state => state.planetsLoadError || state.recordsLoadError);
  const fetchPlanets = useAppStore(state => state.fetchPlanets);
  const fetchRecords = useAppStore(state => state.fetchRecords);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(Date.now);
  const closeButton = useRef<HTMLButtonElement>(null);
  const summary = useMemo(() => buildTelemetry(planets, records, now), [planets, records, now]);
  const coverage = summary.moonCount > 0 ? Math.round(summary.activeMoonCount / summary.moonCount * 100) : 0;

  useEffect(() => {
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([fetchPlanets(), fetchRecords()]);
      setNow(Date.now());
    } finally {
      setRefreshing(false);
    }
  };

  const cards = [
    { label: '행성', value: summary.planetCount, unit: '개' },
    { label: '위성', value: summary.moonCount, unit: '개' },
    { label: '학습 기록', value: summary.recordCount, unit: '개' },
    { label: '복습 대기', value: summary.dueCount, unit: '개' },
    { label: '평균 이해도', value: formatAverage(summary.averageUnderstanding), unit: '' },
  ];

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-base/85 p-4 backdrop-blur-xl pointer-events-auto" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="telemetry-title" className="w-[min(94vw,72rem)] max-h-[90vh] overflow-y-auto rounded-3xl border border-hologram-cyan/25 bg-[#081119]/95 p-6 text-white shadow-[0_0_80px_rgba(var(--accent-rgb),0.12)] custom-scrollbar sm:p-10">
        <header className="mb-8 flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-6">
          <div>
            <p className="mb-2 text-xs font-bold tracking-[0.28em] text-hologram-cyan/70">GALACTIC TELEMETRY</p>
            <h2 id="telemetry-title" className="text-2xl font-light tracking-[0.12em]">학습 현황</h2>
            <p className="mt-2 text-sm text-white/45">{username ?? '현재 프로필'}의 행성계</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void refresh()} disabled={refreshing} className="rounded-xl border border-white/15 px-4 py-2.5 text-xs text-white/70 hover:border-hologram-cyan/50 hover:text-white disabled:opacity-40">{refreshing ? '불러오는 중...' : '새로고침'}</button>
            <button ref={closeButton} type="button" onClick={onClose} aria-label="텔레메트리 닫기" className="rounded-xl border border-white/15 px-4 py-2.5 text-xs text-white/70 hover:border-danger/40 hover:text-white">닫기</button>
          </div>
        </header>

        {dataLoadError && <p role="alert" className="mb-6 rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">학습 데이터를 불러오지 못했습니다. 연결을 확인하고 새로고침해 주세요. 아래 값은 마지막으로 불러온 데이터입니다.</p>}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {cards.map(card => (
            <div key={card.label} className="rounded-2xl border border-white/10 bg-white/[0.035] p-5">
              <p className="text-sm tracking-[0.12em] text-white/45">{card.label}</p>
              <p className="mt-3 text-3xl font-light text-hologram-cyan">{card.value}<span className="ml-1 text-sm text-white/40">{card.unit}</span></p>
            </div>
          ))}
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-white/10 bg-black/20 p-5">
            <div className="mb-3 flex justify-between gap-3 text-sm"><span className="text-white/70">기록이 있는 위성</span><span className="text-hologram-cyan">{summary.activeMoonCount} / {summary.moonCount}</span></div>
            <div role="progressbar" aria-label="기록이 있는 위성 비율" aria-valuenow={coverage} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-hologram-cyan" style={{ width: `${coverage}%` }} /></div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/20 p-5">
            <p className="text-sm text-white/70">숙련 단계 4 이상</p>
            <p className="mt-3 text-2xl font-light text-hologram-cyan">{summary.masteryCount}<span className="ml-2 text-sm text-white/40">/ {summary.recordCount}개 기록</span></p>
          </div>
        </div>

        <section className="mt-10" aria-labelledby="planet-telemetry-title">
          <h3 id="planet-telemetry-title" className="mb-4 text-sm font-bold tracking-[0.16em] text-white/75">행성별 현황</h3>
          {summary.planets.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-sm text-white/50">행성을 추가하면 이곳에 학습 현황이 표시됩니다.</p>
          ) : (
            <div className="space-y-2">
              {summary.planets.map(planet => (
                <div key={planet.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-xl border border-white/10 bg-white/[0.025] p-4 md:grid-cols-[minmax(0,1fr)_repeat(4,minmax(5rem,7rem))]">
                  <span className="truncate text-sm font-medium text-white/85">{planet.name}</span>
                  <span className="text-right text-xs text-white/50">위성 {planet.moonCount}</span>
                  <span className="text-right text-xs text-white/50">기록 {planet.recordCount}</span>
                  <span className="text-right text-xs text-warning/80">복습 {planet.dueCount}</span>
                  <span className="text-right text-xs text-hologram-cyan">이해도 {formatAverage(planet.averageUnderstanding)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </section>
    </div>
  );
};
