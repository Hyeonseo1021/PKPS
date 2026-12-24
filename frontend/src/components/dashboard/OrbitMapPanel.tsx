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
    <div className="p-5 pb-3">
      <ul className="flex flex-col gap-2">
        {planet.moons.map(sat => {
          const notes = records.filter(r => r.moonId === sat.id);
          const growth = moonGrowth(notes, now);
          const color = getDifficultyColor(sat.difficulty);
          return (
            <li key={sat.id}>
              <button
                onClick={() => setSelectedMoonId(sat.id)}
                className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-left transition-colors hover:border-white/20 hover:bg-white/[0.06]"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] text-white/92">{sat.name}</span>
                  <span className="mt-0.5 block text-xs text-white/50">
                    {growth.label} · 기록 {growth.notes}개 · <span style={{ color }}>{difficultyLabel(sat.difficulty)}</span>
                  </span>
                </span>
                <span className="text-white/30" aria-hidden="true">›</span>
              </button>
            </li>
          );
        })}
      </ul>
      {planet.moons.length === 0 && (
        <p className="py-8 text-center text-sm text-white/50">아직 위성이 없어요. 공부할 주제를 위성으로 띄워 보세요.</p>
      )}
    </div>
  );
};
