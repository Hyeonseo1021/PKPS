import { useEffect, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { kindText, type ProposedConcept, type ProposedRelation } from '../utils/concepts';

/** AI proposes the concepts in a note and how they relate; the person keeps what is right. */
export const ConceptExtractModal = ({ source, sourceId, onClose, queue }: {
  source: 'record' | 'term'; sourceId: string; onClose: () => void;
  /** Going through many notes: where this one is, its title, and how to go on to the next. */
  queue?: { index: number; total: number; title: string; next: () => void };
}) => {
  const profileId = useAppStore(s => s.profileId);
  const fetchConceptGraph = useAppStore(s => s.fetchConceptGraph);
  const [concepts, setConcepts] = useState<(ProposedConcept & { keep: boolean })[] | null>(null);
  const [relations, setRelations] = useState<(ProposedRelation & { keep: boolean })[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/concepts/propose`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify({ source, sourceId }) });
        const data = await readApiResponse<{ concepts: ProposedConcept[]; relations: ProposedRelation[] }>(res, '개념을 뽑지 못했습니다.');
        if (cancelled) return;
        setConcepts(data.concepts.map(c => ({ ...c, keep: true })));
        setRelations(data.relations.map(r => ({ ...r, keep: true })));
      } catch (cause) {
        if (!cancelled) { setConcepts([]); setError(requestErrorMessage(cause, '개념을 뽑지 못했습니다. LM Studio를 확인해 주세요.')); }
      }
    })();
    return () => { cancelled = true; };
  }, [profileId, source, sourceId]);

  const kept = (concepts ?? []).filter(c => c.keep && c.name.trim());
  const keptNames = new Set(kept.map(c => c.name));
  const dropped = new Set((concepts ?? []).filter(c => !c.keep).map(c => c.name));
  const usable = relations.filter(r => r.keep && !dropped.has(r.from) && !dropped.has(r.to));

  const save = async () => {
    if (saving || kept.length === 0) return;
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/concepts/apply`, {
        method: 'POST', headers: profileHeaders(profileId, true),
        body: JSON.stringify({ source, sourceId, concepts: kept.map(({ name, aliases, description }) => ({ name: name.trim(), aliases, description })), relations: usable.map(({ from, to, kind }) => ({ from, to, kind })) }),
      });
      await readApiResponse(res, '개념을 저장하지 못했습니다.');
      await fetchConceptGraph();
      if (queue) queue.next(); else onClose();
    } catch (cause) {
      setError(requestErrorMessage(cause, '개념을 저장하지 못했습니다.'));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[920] flex items-center justify-center bg-black/70 backdrop-blur-sm pointer-events-auto" onClick={onClose}>
      <div role="dialog" aria-label="개념 뽑기" className="custom-scrollbar max-h-[88vh] w-[min(94vw,44rem)] overflow-y-auto rounded-3xl border border-white/10 bg-[#070b16]/95 p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
        {queue && <p className="text-sm text-hologram-cyan">개념 없는 기록 {queue.index + 1} / {queue.total} · {queue.title}</p>}
        <h2 className="text-2xl text-white">개념 뽑기</h2>
        <p className="mt-1 text-sm text-white/65">맞는 것만 남기세요. 이름은 고칠 수 있고, 이미 있는 개념은 그대로 이어져요.</p>
        {concepts === null && <p className="mt-6 text-white/65">AI가 기록을 읽고 있어요…</p>}
        {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
        {concepts && concepts.length > 0 && (
          <>
            <h3 className="mt-5 text-sm text-white/60">개념</h3>
            <ul className="mt-2 flex flex-col gap-2">
              {concepts.map((c, i) => (
                <li key={i} className={`flex items-start gap-3 rounded-xl border border-white/[0.08] p-3 ${c.keep ? '' : 'opacity-45'}`}>
                  <input type="checkbox" checked={c.keep} onChange={() => setConcepts(list => list!.map((x, j) => (j === i ? { ...x, keep: !x.keep } : x)))} className="mt-2 h-4 w-4 accent-[var(--accent)]" aria-label="남기기" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <input
                        value={c.name}
                        disabled={c.existing}
                        onChange={e => {
                          const name = e.target.value;
                          setRelations(rs => rs.map(r => ({ ...r, from: r.from === c.name ? name : r.from, to: r.to === c.name ? name : r.to })));
                          setConcepts(list => list!.map((x, j) => (j === i ? { ...x, name } : x)));
                        }}
                        className="min-w-0 flex-1 rounded-md border border-white/[0.1] bg-black/20 px-2 py-1 text-white outline-none focus:border-white/30 disabled:border-transparent disabled:bg-transparent"
                      />
                      {c.existing && <span className="shrink-0 rounded bg-white/[0.08] px-2 py-0.5 text-xs text-white/65">이미 있는 개념</span>}
                    </div>
                    {c.description && <p className="mt-1 text-sm text-white/65">{c.description}</p>}
                    {c.aliases.length > 0 && <p className="mt-0.5 text-xs text-white/45">다른 이름: {c.aliases.join(', ')}</p>}
                  </div>
                </li>
              ))}
            </ul>
            {relations.length > 0 && (
              <>
                <h3 className="mt-5 text-sm text-white/60">관계</h3>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {relations.map((r, i) => {
                    const off = dropped.has(r.from) || dropped.has(r.to);
                    return (
                      <li key={i} className={`flex items-center gap-3 rounded-lg border border-white/[0.06] px-3 py-2 text-sm ${r.keep && !off ? '' : 'opacity-45'}`}>
                        <input type="checkbox" checked={r.keep && !off} disabled={off} onChange={() => setRelations(rs => rs.map((x, j) => (j === i ? { ...x, keep: !x.keep } : x)))} className="h-4 w-4 accent-[var(--accent)]" aria-label="남기기" />
                        <span className={keptNames.has(r.from) ? 'text-white' : 'text-white/70'}>{r.from}</span>
                        <span className="rounded bg-white/[0.07] px-2 py-0.5 text-xs text-white/70">{kindText(r.kind)}</span>
                        <span className={keptNames.has(r.to) ? 'text-white' : 'text-white/70'}>{r.to}</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 text-xs text-white/45">"A 먼저 알아야 함 B"는 A를 알아야 B를 이해할 수 있다는 뜻이에요.</p>
              </>
            )}
          </>
        )}
        <div className="mt-6 flex justify-end gap-3">
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-white/70 hover:text-white">{queue ? '그만하기' : '취소'}</button>
          {queue && <button onClick={queue.next} className="rounded-lg border border-white/15 px-4 py-2 text-sm text-white/85 hover:bg-white/[0.06]">건너뛰기</button>}
          <button onClick={() => void save()} disabled={saving || kept.length === 0} className="rounded-lg bg-hologram-cyan px-5 py-2 text-sm font-medium text-black hover:bg-white disabled:opacity-30">
            {saving ? '저장 중…' : `개념 ${kept.length}개 저장`}
          </button>
        </div>
      </div>
    </div>
  );
};
