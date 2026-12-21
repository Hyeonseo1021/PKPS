import { useState } from 'react';
import { difficultyLabel, getDifficultyColor, useAppStore } from '../../store/appStore';
import { moonGrowth } from '../../utils/moonGrowth';

export const OrbitMapPanel = () => {
  const selectedPlanetId = useAppStore(s => s.selectedPlanetId);
  const setSelectedMoonId = useAppStore(s => s.setSelectedMoonId);
  const planet = useAppStore(s => s.planets.find(p => p.id === selectedPlanetId));
  const records = useAppStore(s => s.knowledgeRecords);
  const [now] = useState(Date.now);

  if (!planet) return null;

  return (
    <div className="p-8 bg-black/40 backdrop-blur-3xl border border-white/5 rounded-xl shadow-2xl h-full relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-1 bg-white/20" />

      <h2 className="text-white/78 font-medium tracking-[0.2em] mb-6 text-sm">위성 탐색</h2>

      <div className="flex space-x-4 overflow-x-auto pb-4 custom-scrollbar">
        {planet.moons.map(sat => (
          <div key={sat.id} onClick={() => setSelectedMoonId(sat.id)} className="flex flex-col items-center justify-center min-w-[140px] p-4 bg-white/5 border border-white/10 rounded-lg hover:bg-white/10 transition-colors cursor-pointer group relative overflow-hidden">
            <div className="absolute inset-0 opacity-0 group-hover:opacity-10 transition-opacity" style={{ backgroundColor: getDifficultyColor(sat.difficulty) }} />
            <span className="text-white/95 font-normal tracking-wider text-sm mb-2">{sat.name}</span>
            <span className="text-xs tracking-widest " style={{ color: getDifficultyColor(sat.difficulty) }}>
              난이도 {sat.difficulty} · {difficultyLabel(sat.difficulty)}
            </span>
            <span className="mt-1.5 text-xs text-white/60">{moonGrowth(records.filter(r => r.moonId === sat.id), now).label}</span>
          </div>
        ))}
        {planet.moons.length === 0 && (
          <div className="w-full text-center text-white/45 text-sm py-8 font-normal tracking-widest">
            위성이 탐지되지 않습니다.
          </div>
        )}
      </div>
    </div>
  );
};
