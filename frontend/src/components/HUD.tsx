import { type ReactNode, useCallback, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { AddSubjectModal } from './AddSubjectModal';
import { DailyDiary } from './DailyDiary';
import { TelemetryModal } from './TelemetryModal';

export const HUD = ({ children }: { children: ReactNode }) => {
  const addPlanet = useAppStore(s => s.addPlanet);
  const selectedPlanetId = useAppStore(s => s.selectedPlanetId);
  const selectedMoonId = useAppStore(s => s.selectedMoonId);
  const alienEncounterPlanetId = useAppStore(s => s.alienEncounterPlanetId);
  const alienEncounterMoonId = useAppStore(s => s.alienEncounterMoonId);
  const isSidebarOpen = useAppStore(s => s.isSidebarOpen);
  const toggleSidebar = useAppStore(s => s.toggleSidebar);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showTelemetry, setShowTelemetry] = useState(false);
  const [coordinate] = useState(() => Math.random().toFixed(4));
  const closeTelemetry = useCallback(() => setShowTelemetry(false), []);

  const handleClose = () => {
    window.close();
  };

  const isOverlayOpen = Boolean(selectedPlanetId || selectedMoonId || alienEncounterPlanetId || alienEncounterMoonId);
  const hudOpacity = isOverlayOpen ? 'opacity-0 pointer-events-none' : 'opacity-100';

  return (
    <div className="relative w-screen h-screen box-border overflow-hidden bg-[#030508] font-sans">
      {/* 3D Scene / Content */}
      <div className="absolute inset-0 z-0 pointer-events-auto">
        {children}
      </div>

      {/* Top Drag Region */}
      <div className="absolute top-0 left-0 right-0 h-8 z-[200] pointer-events-auto" style={{ WebkitAppRegion: 'drag' } as any} />

      {/* --- CLEAN MINIMAL SCIFI HUD --- */}
      <div inert={isOverlayOpen} className={`absolute inset-0 z-50 pointer-events-none transition-all duration-700 ${hudOpacity}`}>

        {/* 1. TOP LEFT: 사이드바 & 상태창 (깔끔한 라운드 박스) */}
        <div className={`absolute top-6 left-6 flex items-center gap-4 ${selectedPlanetId ? 'pointer-events-none' : 'pointer-events-auto'}`}>
          <button
            onClick={toggleSidebar}
            className="w-12 h-12 flex flex-col justify-center items-center gap-1.5 rounded-2xl bg-white/5 backdrop-blur-md border border-white/10 hover:border-hologram-cyan/50 transition-all duration-300 group"
          >
            <span className={`w-5 h-[2px] bg-white/80 group-hover:bg-hologram-cyan transition-all duration-300 ${isSidebarOpen ? 'rotate-45 translate-y-[8px]' : ''}`}></span>
            <span className={`w-5 h-[2px] bg-white/80 group-hover:bg-hologram-cyan transition-all duration-300 ${isSidebarOpen ? 'opacity-0' : ''}`}></span>
            <span className={`w-5 h-[2px] bg-white/80 group-hover:bg-hologram-cyan transition-all duration-300 ${isSidebarOpen ? '-rotate-45 -translate-y-[8px]' : ''}`}></span>
          </button>

          <div className="h-12 px-5 flex items-center gap-4 rounded-2xl bg-white/5 backdrop-blur-md border border-white/10 text-[11px] tracking-[0.2em]">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-hologram-cyan animate-pulse"></span>
              <span className="text-white/80">SYSTEM <span className="text-white font-medium">ON</span></span>
            </div>
            <span className="w-px h-3 bg-white/20"></span>
            <span className="text-white/60">ORBIT <span className="text-hologram-cyan">STABLE</span></span>
          </div>
        </div>

        {/* 2. TOP RIGHT: 좌표 & 닫기 버튼 */}
        <div className={`absolute top-6 right-6 flex items-center gap-4 ${selectedPlanetId ? 'pointer-events-none' : 'pointer-events-auto'}`}>
          <div className="hidden md:flex h-12 px-5 items-center rounded-2xl bg-white/5 backdrop-blur-md border border-white/10 text-[11px] tracking-[0.2em] text-white/60 font-mono">
            COORD // <span className="text-white ml-2">{coordinate}</span>
          </div>

          <button
            onClick={handleClose}
            className="w-12 h-12 flex justify-center items-center rounded-2xl bg-white/5 backdrop-blur-md border border-white/10 text-white/60 hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/30 transition-all duration-300"
            style={{ WebkitAppRegion: 'no-drag' } as any}
          >
            <span className="text-sm">✕</span>
          </button>
        </div>

        {/* 3. BOTTOM CENTER: 메인 액션 버튼 (미니멀 캡슐 형태) */}
        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 pointer-events-auto">
          <button
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-3 h-14 px-8 rounded-full bg-hologram-cyan/10 backdrop-blur-md border border-hologram-cyan/30 hover:bg-hologram-cyan/20 hover:border-hologram-cyan/80 transition-all duration-300 shadow-[0_0_15px_rgba(0,255,255,0.1)] hover:shadow-[0_0_25px_rgba(0,255,255,0.2)] group"
          >
            <span className="text-hologram-cyan text-xl font-light mb-0.5 group-hover:scale-110 transition-transform">+</span>
            <span className="text-hologram-cyan text-xs font-medium tracking-[0.2em] pt-0.5 group-hover:text-white transition-colors">
              새로운 행성 추가
            </span>
          </button>
        </div>

        {/* 4. BOTTOM RIGHT: 갤럭틱 텔레메트리 */}
        <div className="absolute bottom-10 right-8 pointer-events-auto">
          <button
            onClick={() => setShowTelemetry(true)}
            className="text-[10px] tracking-[0.2em] text-white/40 hover:text-hologram-cyan transition-colors"
          >
            하위보드 텔레메트리
          </button>
        </div>
      </div>

      {/* Modals & Overlays */}
      {showAddModal && (
        <AddSubjectModal
          title="새로운 탐사 목표 (행성) 추가"
          placeholder="목표명"
          onClose={() => setShowAddModal(false)}
          onSubmit={(name, difficulty) => addPlanet(name, difficulty)}
        />
      )}

      <DailyDiary />
      {showTelemetry && <TelemetryModal onClose={closeTelemetry} />}
    </div>
  );
};
