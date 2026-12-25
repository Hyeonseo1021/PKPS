import { lazy, Suspense, useEffect, useState } from 'react';
import { HUD } from './components/HUD';
import { Onboarding } from './components/Onboarding';
import { MainPlanetDashboard } from './components/dashboard/MainPlanetDashboard';
import { ProbeMission } from './components/ProbeMission';
import { ConceptPage } from './components/ConceptPage';
import { Constellation } from './components/Constellation';
import { WeeklyReport } from './components/WeeklyReport';
import { FocusVoyage } from './components/FocusVoyage';
import { CrewTraining } from './components/CrewTraining';
import { CapsuleLayer } from './components/Capsules';
import { BadgeLayer } from './components/BadgeCase';
import { RepairCall } from './components/RepairCall';
import { RadioPlayer } from './components/RadioPlayer';
import { AlignmentLayer } from './components/AlignmentLayer';
import { weekKey } from './utils/weeklyReport';
import { useAppStore } from './store/appStore';

const SimLab = lazy(() => import('./components/sim/SimLab').then(({ SimLab }) => ({ default: SimLab })));
const CosmicScene = lazy(() => import('./components/CosmicScene').then(({ CosmicScene }) => ({ default: CosmicScene })));
const DailyTaskPanel = lazy(() => import('./components/dashboard/DailyTaskPanel').then(({ DailyTaskPanel }) => ({ default: DailyTaskPanel })));
const KnowledgeRecordModal = lazy(() => import('./components/KnowledgeRecordModal').then(({ KnowledgeRecordModal }) => ({ default: KnowledgeRecordModal })));
const TalkModal = lazy(() => import('./components/TalkModal').then(({ TalkModal }) => ({ default: TalkModal })));
const AsteroidDefense = lazy(() => import('./components/AsteroidDefense').then(({ AsteroidDefense }) => ({ default: AsteroidDefense })));
const PracticeModal = lazy(() => import('./components/PracticeModal').then(({ PracticeModal }) => ({ default: PracticeModal })));
const AlienEncounterModal = lazy(() => import('./components/AlienEncounterModal').then(({ AlienEncounterModal }) => ({ default: AlienEncounterModal })));

function App() {
  const profileId = useAppStore((state) => state.profileId);
  const selectedPlanetId = useAppStore((state) => state.selectedPlanetId);
  const setSelectedPlanetId = useAppStore((state) => state.setSelectedPlanetId);
  const selectedMoonId = useAppStore((state) => state.selectedMoonId);
  const alienEncounterPlanetId = useAppStore((state) => state.alienEncounterPlanetId);
  const alienEncounterMoonId = useAppStore((state) => state.alienEncounterMoonId);
  const practiceScope = useAppStore((state) => state.practiceScope);
  const defensePlanetId = useAppStore((state) => state.defensePlanetId);
  const constellationOpen = useAppStore((state) => state.constellationOpen);
  const focusOpen = useAppStore((state) => state.focusOpen);
  const talkScope = useAppStore((state) => state.talkScope);
  const simScope = useAppStore((state) => state.simScope);
  const isSceneCovered = Boolean(selectedMoonId || alienEncounterPlanetId || alienEncounterMoonId || practiceScope || talkScope || defensePlanetId || constellationOpen || focusOpen || simScope);
  const fetchPlanets = useAppStore((state) => state.fetchPlanets);
  const fetchRecords = useAppStore((state) => state.fetchRecords);
  const fetchTerms = useAppStore((state) => state.fetchTerms);
  const fetchConceptGraph = useAppStore((state) => state.fetchConceptGraph);
  const fetchCapsules = useAppStore((state) => state.fetchCapsules);
  const fetchAchievements = useAppStore((state) => state.fetchAchievements);
  const weeklyOpen = useAppStore((state) => state.weeklyOpen);
  const setWeeklyOpen = useAppStore((state) => state.setWeeklyOpen);
  const hasRecords = useAppStore((state) => state.knowledgeRecords.length > 0);
  const planetsLoadError = useAppStore((state) => state.planetsLoadError);
  const recordsLoadError = useAppStore((state) => state.recordsLoadError);
  const [retryingLoad, setRetryingLoad] = useState(false);

  const retryDataLoad = async () => {
    setRetryingLoad(true);
    try {
      await Promise.all([fetchPlanets(), fetchRecords()]);
    } finally {
      setRetryingLoad(false);
    }
  };

  useEffect(() => {
    if (profileId) {
      void fetchPlanets();
      void fetchRecords();
      void fetchTerms();
      void fetchConceptGraph();
      void fetchCapsules();
      void fetchAchievements();
    }
  }, [profileId, fetchPlanets, fetchRecords, fetchTerms, fetchConceptGraph, fetchCapsules, fetchAchievements]);

  // The weekly report opens by itself the first time the app is used in a new week (from Monday),
  // once there is something to report on.
  useEffect(() => {
    // Not over a simulation: keeping its result can make the profile's first record.
    if (!profileId || !hasRecords || simScope) return;
    const key = `pkps.weeklyReport.${profileId}`;
    const week = weekKey(Date.now());
    try {
      if (localStorage.getItem(key) === week) return;
      localStorage.setItem(key, week);
    } catch { return; }
    setWeeklyOpen(true);
  }, [profileId, hasRecords, simScope, setWeeklyOpen]);

  if (!profileId) return <Onboarding />;

  return (
    <HUD>
      <Suspense fallback={<div className="absolute inset-0 bg-base" />}>
        <CosmicScene paused={isSceneCovered} />
        <DailyTaskPanel />
        {(planetsLoadError || recordsLoadError) && (
          <div role="alert" className="absolute top-24 left-1/2 z-[100] w-[min(92vw,38rem)] -translate-x-1/2 rounded-2xl border border-danger/40 bg-[#180d14]/95 p-5 text-white shadow-2xl backdrop-blur-xl pointer-events-auto">
            <p className="text-sm font-semibold">학습 데이터를 불러오지 못했습니다.</p>
            <p className="mt-1 text-xs text-white/85">백엔드 연결을 확인한 뒤 다시 시도해 주세요. 기존 데이터는 삭제되지 않았습니다.</p>
            <button onClick={() => void retryDataLoad()} disabled={retryingLoad} className="mt-4 rounded-full border border-danger/50 px-5 py-2 text-xs font-bold text-danger transition hover:bg-danger/20 disabled:cursor-wait disabled:opacity-50">
              {retryingLoad ? '다시 불러오는 중...' : '다시 시도'}
            </button>
          </div>
        )}
        {selectedPlanetId && !selectedMoonId && !alienEncounterPlanetId && !alienEncounterMoonId && !practiceScope && !talkScope && !defensePlanetId && (
          <>
            <MainPlanetDashboard />
            <button
              onClick={(event) => {
                event.stopPropagation();
                setSelectedPlanetId(null);
              }}
              onPointerDown={(event) => event.stopPropagation()}
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              className="absolute top-3 left-4 z-[9999] flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-white/72 transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <span aria-hidden="true">←</span> 행성 화면 나가기
            </button>
          </>
        )}
        <KnowledgeRecordModal />
        <ProbeMission />
        <Constellation />
        <ConceptPage />
        <FocusVoyage />
        <CrewTraining />
        <CapsuleLayer />
        <BadgeLayer />
        <RepairCall />
        <RadioPlayer />
        <AlignmentLayer />
        {weeklyOpen && <WeeklyReport onClose={() => setWeeklyOpen(false)} />}
        <PracticeModal />
        {/* Its own boundary: loading the game the first time must not hide (and break) the 3D scene. */}
        {defensePlanetId && <Suspense fallback={<div className="fixed inset-0 z-[700] bg-black" />}><AsteroidDefense /></Suspense>}
        {simScope && <Suspense fallback={<div className="fixed inset-0 z-[720] bg-base" />}><SimLab /></Suspense>}
        <TalkModal />
        <AlienEncounterModal />
      </Suspense>
    </HUD>
  );
}

export default App;
