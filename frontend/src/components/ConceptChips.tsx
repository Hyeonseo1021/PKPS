import { useEffect, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse } from '../utils/apiError';
import { weakRoots } from '../utils/concepts';
import { ConceptExtractModal } from './ConceptExtractModal';

/** Beside a record: the concepts it is about, a way to find them with AI, and a warning when
 *  something that must come first is itself weak. */
export const ConceptChips = ({ recordId }: { recordId: string }) => {
  const profileId = useAppStore(s => s.profileId);
  const graph = useAppStore(s => s.conceptGraph);
  const openConcept = useAppStore(s => s.openConcept);
  const [concepts, setConcepts] = useState<{ id: string; name: string }[] | null>(null);
  const [extracting, setExtracting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/concepts/of/record/${encodeURIComponent(recordId)}`, { headers: profileHeaders(profileId) });
        const data = await readApiResponse<{ id: string; name: string }[]>(res, '');
        if (!cancelled) setConcepts(data);
      } catch {
        if (!cancelled) setConcepts([]);
      }
    })();
    return () => { cancelled = true; };
  }, [recordId, profileId, graph]);

  const roots = graph && concepts ? weakRoots(graph, concepts.map(c => c.id)).slice(0, 3) : [];
  return (
    <section className="rounded-2xl border border-white/[0.08] bg-panel p-5 text-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-white/65">개념</h2>
        <button onClick={() => setExtracting(true)} className="text-white/70 underline underline-offset-4 hover:text-white">
          {concepts && concepts.length > 0 ? '다시 뽑기' : 'AI로 개념 뽑기'}
        </button>
      </div>
      {concepts && concepts.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {concepts.map(c => (
            <button key={c.id} onClick={() => openConcept(c.id)} className="rounded-md border border-hologram-cyan/30 bg-hologram-cyan/[0.07] px-2.5 py-1 text-white/90 hover:border-hologram-cyan/60">
              {c.name}
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-2 leading-6 text-white/55">아직 개념 지도에 연결되지 않았어요. 개념을 뽑으면 다른 기록·과목과 이어져요.</p>
      )}
      {roots.length > 0 && (
        <div className="mt-4 rounded-lg bg-danger/[0.08] px-3 py-2.5">
          <p className="text-danger/90">먼저 다질 개념</p>
          <p className="mt-1 leading-6 text-white/80">
            이 기록을 이해하려면 먼저 알아야 하는 개념이 아직 약해요:{' '}
            {roots.map((r, i) => (
              <span key={r.id}>
                {i > 0 && ', '}
                <button onClick={() => openConcept(r.id)} className="underline underline-offset-4 hover:text-white">{r.name}</button>
                <span className="text-white/50"> ({r.mastery}%)</span>
              </span>
            ))}
          </p>
        </div>
      )}
      {extracting && <ConceptExtractModal source="record" sourceId={recordId} onClose={() => setExtracting(false)} />}
    </section>
  );
};
