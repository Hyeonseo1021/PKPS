import { type ReactNode, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { AddSubjectModal } from './AddSubjectModal';
import { DailyDiary } from './DailyDiary';

export const HUD = ({ children }: { children: ReactNode }) => {
  const addPlanet = useAppStore(s => s.addPlanet);
  const selectedPlanetId = useAppStore(s => s.selectedPlanetId);
  const isSidebarOpen = useAppStore(s => s.isSidebarOpen);
  const toggleSidebar = useAppStore(s => s.toggleSidebar);
  const setDiaryOpen = useAppStore(s => s.setDiaryOpen);

  const [showAddModal, setShowAddModal] = useState(false);

  const handleClose = () => {
    window.close();
  };

  const hudOpacity = selectedPlanetId ? 'opacity-0 pointer-events-none' : 'opacity-100';

  return (
    <div className="relative w-screen h-screen box-border pointer-events-none z-10 overflow-hidden flex flex-col bg-space-black">
      {/* Top Drag Region (For Electron/Tauri window dragging if applicable) */}
      <div className="absolute top-0 left-0 right-0 h-8 z-[200] pointer-events-auto" style={({ WebkitAppRegion: 'drag' } as any)} />

      {/* 1. TOP HEADER BAR */}
      <div className={`h-14 w-full bg-space-panel/95 border-b border-hologram-cyan/30 flex items-center justify-between px-6 pointer-events-auto z-[100] transition-opacity duration-700 ${hudOpacity}`}>

        {/* Left: Hamburger & Status */}
        <div className="flex items-center gap-6">
          <button
            onClick={toggleSidebar}
            className="w-10 h-10 flex flex-col justify-center items-center gap-1.5 hover:bg-hologram-cyan/20 rounded transition-all cursor-pointer group"
          >
            <span className={`w-5 h-0.5 bg-hologram-cyan rounded-full transition-all duration-300 ${isSidebarOpen ? 'rotate-45 translate-y-2' : ''}`}></span>
            <span className={`w-5 h-0.5 bg-hologram-cyan rounded-full transition-all duration-300 ${isSidebarOpen ? 'opacity-0' : ''}`}></span>
            <span className={`w-5 h-0.5 bg-hologram-cyan rounded-full transition-all duration-300 ${isSidebarOpen ? '-rotate-45 -translate-y-2' : ''}`}></span>
          </button>

          <div className="flex items-center gap-2 text-white/50  text-xs tracking-widest">
            <span className="w-2 h-2 rounded-full bg-hologram-cyan animate-pulse"></span>
            STATUS: <span className="text-white">ONLINE</span>
            <span className="mx-2 text-hologram-cyan/30">|</span>
            ORBITAL: <span className="text-hologram-cyan">STABLE</span>
          </div>
        </div>

        {/* Right: Coordinates & Close */}
        <div className="flex items-center gap-6">
          <div className="text-right text-white/40  text-[10px] tracking-widest hidden md:block">
            <p>DEEP SPACE QUADRANT</p>
            <p>COORD: {Math.random().toFixed(4)} . {Math.random().toFixed(4)}</p>
          </div>
          <button onClick={handleClose} className="text-white/50 hover:text-white text-xl hover:rotate-90 transition-all duration-300 cursor-pointer" style={({ WebkitAppRegion: 'no-drag' } as any)}>
            ✕
          </button>
        </div>
      </div>

      {/* 2. MAIN VIEWPORT */}
      <div className="flex-1 relative w-full overflow-hidden">
        {/* Sleek minimal border & Vignette */}
        <div className={`absolute inset-0 m-4 border border-hologram-cyan/10 rounded-xl z-50 pointer-events-none transition-opacity duration-700 ${hudOpacity}`} style={{ boxShadow: 'inset 0 0 100px rgba(0,0,0,0.8)' }}></div>

        {/* The 3D Scene / Content */}
        <div className="pointer-events-auto absolute inset-0 z-0">
          {children}
        </div>
      </div>

      {/* 3. BOTTOM FOOTER BAR */}
      <div className={`h-12 w-full bg-space-panel/95 border-t border-hologram-cyan/30 flex items-center justify-between px-6 pointer-events-auto z-[100] transition-opacity duration-700 ${hudOpacity}`}>
        <button
          onClick={() => setShowAddModal(true)}
          className="text-hologram-cyan text-xs font-bold tracking-widest flex items-center gap-2 hover:text-white transition-colors"
        >
          <span className="text-lg">+</span> 행성 추가
        </button>

        <button
          onClick={() => setDiaryOpen(true)}
          className="text-white/50 hover:text-hologram-cyan text-xs  tracking-widest transition-colors"
        >
          CAPTAIN'S LOG
        </button>
      </div>

      {showAddModal && (
        <AddSubjectModal
          title="새로운 탐사 목표 (행성) 설정"
          placeholder="목표명"
          onClose={() => setShowAddModal(false)}
          onSubmit={(name, difficulty) => addPlanet(name, difficulty)}
        />
      )}

      <DailyDiary />
    </div>
  );
};
