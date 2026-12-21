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
      <div className="flex items-center gap-2" aria-label={`개척 단계: ${growth.label}`}>
        {STAGE_NAMES.map((name, i) => (
          <span
            key={name}
            className={`rounded-full px-3 py-1 text-sm ${i === growth.stage
              ? growth.neglect >= 0.5 ? 'bg-[#9fb3c8]/20 text-[#cfe0f0]' : 'bg-hologram-cyan/15 text-hologram-cyan'
              : i < growth.stage ? 'text-white/70' : 'text-white/35'}`}
          >
            {name}
          </span>
        ))}
        {growth.neglect >= 0.5 && <span className="text-sm text-[#cfe0f0]">식어 가는 중</span>}
      </div>
      <p className="mt-2 text-sm text-white/60">
        {growth.notes > 0 && `기록 ${growth.notes}개 · 평균 이해도 ${growth.average}% · `}{growth.hint}
      </p>
    </div>
  );
};
