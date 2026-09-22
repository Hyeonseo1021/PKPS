import { useEffect } from 'react';
import { HUD } from './components/HUD';
import { Onboarding } from './components/Onboarding';
import { CosmicScene } from './components/CosmicScene';
import { MainPlanetDashboard } from './components/dashboard/MainPlanetDashboard';
import { DailyTaskPanel } from './components/dashboard/DailyTaskPanel';
import { KnowledgeRecordModal } from './components/KnowledgeRecordModal';
import { AlienEncounterModal } from './components/AlienEncounterModal';
import { useAppStore } from './store/appStore';

function App() {
  const username = useAppStore(s => s.username);
  const selectedPlanetId = useAppStore(s => s.selectedPlanetId);
  const setSelectedPlanetId = useAppStore(s => s.setSelectedPlanetId);
  const selectedMoonId = useAppStore(s => s.selectedMoonId);
  const setSelectedMoonId = useAppStore(s => s.setSelectedMoonId);
  const fetchPlanets = useAppStore(s => s.fetchPlanets);
  const fetchRecords = useAppStore(s => s.fetchRecords);

  useEffect(() => {
    if (username) {
      fetchPlanets();
      fetchRecords();
    }
  }, [username, fetchPlanets, fetchRecords]);

  if (!username) {
    return <Onboarding />;
  }

  return (
    <HUD>
      <CosmicScene />
      
      {/* 메인 화면 (행성 미선택 상태) 일일 과제 패널 */}
      <DailyTaskPanel />
      
      {/* 행성이 선택되었으나 위성이 선택되지 않은 상태: 행성 관제 모드 (사이드 패널) */}
      {selectedPlanetId && !selectedMoonId && (
        <>
          <MainPlanetDashboard />
          <button 
            onClick={() => setSelectedPlanetId(null)}
            className="absolute top-20 left-10 text-white/50 font-light text-sm tracking-[0.3em] hover:text-hologram-cyan z-50 flex items-center gap-2 transition-all hover:-translate-x-2 pointer-events-auto"
          >
            <span className="text-xl">‹</span> ESCAPE ORBIT
          </button>
        </>
      )}

      {/* 위성이 선택된 상태: 지식 기록 모달 */}
      <KnowledgeRecordModal />

      {/* 외계인 조우 모드 */}
      <AlienEncounterModal />
    </HUD>
  );
}

export default App;
