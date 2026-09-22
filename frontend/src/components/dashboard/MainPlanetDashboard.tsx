import { useState } from 'react';
import { CommPanel } from './CommPanel';
import { RadarPanel } from './RadarPanel';
import { OrbitMapPanel } from './OrbitMapPanel';
import { useAppStore } from '../../store/appStore';
import { AddSubjectModal } from '../AddSubjectModal';
import { ConfirmModal } from '../ConfirmModal';

export const MainPlanetDashboard = () => {
  const selectedPlanetId = useAppStore(s => s.selectedPlanetId);
  const setSelectedPlanetId = useAppStore(s => s.setSelectedPlanetId);
  const planet = useAppStore(s => s.planets.find(p => p.id === selectedPlanetId));
  const addMoon = useAppStore(s => s.addMoon);
  const updatePlanet = useAppStore(s => s.updatePlanet);
  const deletePlanet = useAppStore(s => s.deletePlanet);
  const knowledgeRecords = useAppStore(s => s.knowledgeRecords) || [];

  const [showAddMoon, setShowAddMoon] = useState(false);
  const [showEditPlanet, setShowEditPlanet] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  if (!planet) return null;

  const planetMoonIds = planet.moons.map(m => m.id);
  const totalRecords = knowledgeRecords.filter(r => planetMoonIds.includes(r.moonId)).length;

  const handleDeletePlanet = () => {
    deletePlanet(planet.id);
    setSelectedPlanetId(null);
    setShowDeleteConfirm(false);
  };


  return (
    <>
      <div className="absolute right-0 top-14 bottom-12 w-[450px] p-8 pointer-events-auto flex flex-col bg-space-panel/95 backdrop-blur-3xl border-l border-hologram-cyan/30 shadow-[-20px_0_50px_rgba(0,0,0,0.9)] z-40">

        <div className="flex justify-between items-start mb-8 pb-4 border-b border-white/10">
          <div>
            <h1 className="text-2xl font-light tracking-[0.2em] text-white/90 uppercase">
              {planet.name}
            </h1>
            <span className="text-[#00e5ff] font-medium text-xs block mt-2">SYSTEM CONTROL PANEL</span>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setShowEditPlanet(true)}
              className="px-3 py-1 bg-white/5 border border-white/20 text-white/70 hover:bg-white/20 hover:text-white transition-all text-[10px]  tracking-widest"
            >
              EDIT
            </button>
            <button
              onClick={() => {
                if (totalRecords > 0) {
                  setShowDeleteConfirm(true);
                } else {
                  handleDeletePlanet();
                }
              }}
              className="px-3 py-1 bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500 hover:text-black transition-all text-[10px]  tracking-widest"
            >
              DELETE
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-6 flex-1 overflow-y-auto custom-scrollbar pr-2">
          {/* 주요 통계 위젯 */}
          <div className="flex gap-4">
            <div className="flex-1 bg-white/5 border border-white/10 p-4 rounded-lg backdrop-blur-md relative overflow-hidden">
              <div className="absolute top-0 right-0 p-2 opacity-20"><span className="text-4xl">📚</span></div>
              <p className="text-white/50 text-xs  tracking-widest mb-1">KNOWLEDGE CORE</p>
              <p className="text-3xl font-light text-white">{planet.moons.length} <span className="text-sm text-white/50">NODES</span></p>
            </div>
            <div className="flex-1 bg-red-500/10 border border-red-500/30 p-4 rounded-lg backdrop-blur-md relative overflow-hidden">
              <div className="absolute top-0 right-0 p-2 opacity-20"><span className="text-4xl">☄️</span></div>
              <p className="text-red-400/80 text-xs  tracking-widest mb-1">METEOR THREAT</p>
              <p className="text-3xl font-light text-red-400">{Math.floor(Math.random() * 30 + 10)}<span className="text-sm text-red-400/50">%</span></p>
            </div>
          </div>

          <div className="bg-hologram-cyan/10 border border-hologram-cyan/30 p-4 rounded-lg backdrop-blur-md relative overflow-hidden">
            <div className="absolute top-0 right-0 p-2 opacity-20"><span className="text-4xl">🧠</span></div>
            <p className="text-hologram-cyan/80 text-xs  tracking-widest mb-1">OVERALL COMPREHENSION</p>
            <div className="flex items-end gap-4 mt-2">
              <p className="text-4xl font-light text-hologram-cyan">{Math.floor(Math.random() * 50 + 50)}<span className="text-lg text-hologram-cyan/50">%</span></p>
              <div className="flex-1 h-2 bg-hologram-cyan/20 rounded-full overflow-hidden mb-2">
                <div className="h-full bg-hologram-cyan shadow-hologram-glow w-[75%]" />
              </div>
            </div>
          </div>

          {/* 궤도맵 및 위성 추가 */}
          <div className="flex-1 min-h-[250px] relative">
            <OrbitMapPanel />
            <button
              onClick={() => setShowAddMoon(true)}
              className="absolute bottom-4 right-4 bg-hologram-cyan/10 border border-hologram-cyan/30 text-hologram-cyan px-4 py-2 text-xs font-medium tracking-widest rounded backdrop-blur-md hover:bg-hologram-cyan hover:text-black transition"
            >
              + 위성 궤도 띄우기
            </button>
          </div>
        </div>
      </div>

      {showAddMoon && (
        <AddSubjectModal
          title="새로운 위성(지식) 궤도 띄우기"
          placeholder="소분류명 (예: 미적분 기초)"
          onClose={() => setShowAddMoon(false)}
          onSubmit={(name, difficulty) => addMoon(planet.id, name, difficulty)}
        />
      )}

      {showEditPlanet && (
        <AddSubjectModal
          title="행성 정보 수정"
          placeholder="행성명"
          initialName={planet.name}
          initialDifficulty={planet.difficulty}
          onClose={() => setShowEditPlanet(false)}
          onSubmit={(name, difficulty) => {
            updatePlanet(planet.id, name, difficulty);
            setShowEditPlanet(false);
          }}
        />
      )}

      {showDeleteConfirm && (
        <ConfirmModal
          title="행성계 삭제 경고"
          message={`이 행성을 삭제하면 포함된 위성들과 총 ${totalRecords}개의 지식 노드가 영구적으로 파괴됩니다. 정말 삭제하시겠습니까?`}
          confirmText="DESTROY PLANET"
          cancelText="ABORT"
          isDestructive={true}
          onConfirm={handleDeletePlanet}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
    </>
  );
};
