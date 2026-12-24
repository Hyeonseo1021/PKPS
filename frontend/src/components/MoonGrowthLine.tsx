import { useState } from 'react';
import { useAppStore } from '../store/appStore';
import { moonGrowth, STAGE_NAMES } from '../utils/moonGrowth';

/** Under a moon's name: how far it is settled, the four stages, and what makes it grow. */
export const MoonGrowthLine = ({ moonId }: { moonId: string }) => {
  const records = useAppStore(s => s.knowledgeRecords);
  const [now] = useState(Date.now);
  const growth = moonGrowth(records.filter(r => r.moonId === moonId), now);
  return (
    <div className="mt-4">
      {/* A progress line, not tabs: where the moon is on the way from first landing to a city. */}
      <div className="flex flex-wrap items-center gap-y-1.5" aria-label={`개척 단계: ${growth.label}`}>
        {STAGE_NAMES.map((name, i) => {
          const cold = growth.neglect >= 0.5;
          const reached = i <= growth.stage;
          const current = i === growth.stage;
          return (
            <div key={name} className="flex items-center">
              {i > 0 && <span className={`h-px w-5 ${i <= growth.stage ? 'bg-hologram-cyan/50' : 'bg-white/15'}`} />}
              <span className="flex items-center gap-1.5 px-1.5">
                <span className={`h-2 w-2 rounded-full ${current ? (cold ? 'bg-[#cfe0f0]' : 'bg-hologram-cyan shadow-[0_0_8px_rgba(var(--accent-rgb),0.8)]') : reached ? 'bg-hologram-cyan/50' : 'bg-white/20'}`} />
                <span className={`whitespace-nowrap text-sm ${current ? (cold ? 'text-[#cfe0f0]' : 'text-white') : reached ? 'text-white/60' : 'text-white/35'}`}>{name}</span>
              </span>
            </div>
          );
        })}
        {growth.neglect >= 0.5 && <span className="ml-3 whitespace-nowrap text-sm text-[#cfe0f0]">식어 가는 중</span>}
      </div>
      <p className="mt-2 text-sm text-white/60">
        {growth.notes > 0 && `기록 ${growth.notes}개 · 평균 이해도 ${growth.average}% · `}{growth.hint}
      </p>
    </div>
  );
};
