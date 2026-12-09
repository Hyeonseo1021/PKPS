import { useEffect, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { readApiResponse } from '../utils/apiError';
import { API_BASE } from '../utils/api';
import { isMemo } from '../utils/records';
import type { RelatedResult } from '../utils/search';

/** Other records close to this one, across every planet. Shown beside a record in the notebook. */
export const RelatedRecords = ({ recordId }: { recordId: string }) => {
  const profileId = useAppStore(s => s.profileId);
  const openRecord = useAppStore(s => s.openRecord);
  const [result, setResult] = useState<RelatedResult | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!profileId) return;
    const controller = new AbortController();
    fetch(`${API_BASE}/search/related/${encodeURIComponent(recordId)}?limit=5`, {
      headers: { 'X-Profile-Id': profileId }, signal: controller.signal,
    })
      .then(res => readApiResponse<RelatedResult>(res, '관련 기록을 불러오지 못했습니다.'))
      .then(setResult)
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [recordId, profileId]);

  if (failed) return null;

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-panel p-5 text-sm">
      <h2 className="text-white/45">관련 기록</h2>
      {!result && <p className="mt-3 text-white/35">찾는 중…</p>}
      {result && result.items.length === 0 && (
        <p className="mt-3 leading-6 text-white/35">아직 비슷한 기록이 없어요.</p>
      )}
      {result && result.items.length > 0 && (
        <ul className="mt-2 flex flex-col">
          {result.items.map(item => (
            <li key={item.id}>
              <button
                onClick={() => openRecord({ id: item.id, moonId: item.moonId, planetId: item.planetId })}
                className="-mx-2 flex w-[calc(100%+1rem)] flex-col gap-0.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-white/[0.05]"
              >
                <span className="flex items-center gap-2">
                  <span className="truncate text-white/85">{item.title}</span>
                  {isMemo(item) && <span className="shrink-0 text-xs text-white/40">메모</span>}
                </span>
                <span className="truncate text-xs text-white/35">{item.planetName} › {item.moonName}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {result && (
        <p className="mt-3 text-xs leading-5 text-white/30">
          {result.mode === 'meaning' ? '뜻이 가까운 순서예요.' : '같은 단어가 많이 겹치는 순서예요.'}
        </p>
      )}
    </section>
  );
};
