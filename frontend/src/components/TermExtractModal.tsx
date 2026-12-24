import { useEffect, useRef, useState } from 'react';
import { useAppStore, type TermDraft } from '../store/appStore';
import { requestErrorMessage } from '../utils/apiError';
import { mergeCandidates } from '../utils/termCandidates';

/** AI suggests glossary terms from one or more records (several right after an import);
 *  terms the planet's glossary already has are left out, and only the picked ones are added. */
export const TermExtractModal = ({ recordIds, planetId, moonId, onClose }: { recordIds: string[]; planetId: string; moonId: string; onClose: () => void }) => {
  const extractTerms = useAppStore(s => s.extractTerms);
  const addTerm = useAppStore(s => s.addTerm);
  const [status, setStatus] = useState<'loading' | 'ready' | 'saving' | 'error'>('loading');
  const [candidates, setCandidates] = useState<(TermDraft & { sourceRecordId: string })[]>([]);
  const [progress, setProgress] = useState(0);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [error, setError] = useState('');
  const requested = useRef(false);

  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    void (async () => {
      const found: { recordId: string; drafts: TermDraft[] }[] = [];
      let lastError: unknown = null;
      for (const recordId of recordIds) {
        try {
          found.push({ recordId, drafts: await extractTerms(recordId) });
        } catch (cause) {
          lastError = cause; // one note failing should not lose the others
        }
        setProgress(done => done + 1);
      }
      if (found.length === 0) {
        setError(requestErrorMessage(lastError, '용어를 뽑지 못했습니다. LM Studio 서버를 확인해 주세요.'));
        setStatus('error');
        return;
      }
      const existing = useAppStore.getState().terms.filter(t => t.planetId === planetId).map(t => t.term);
      const merged = mergeCandidates(found, existing);
      setCandidates(merged);
      setPicked(new Set(merged.map((_, i) => i)));
      if (found.length < recordIds.length) setError(`기록 ${recordIds.length - found.length}개에서는 용어를 뽑지 못했어요.`);
      setStatus('ready');
    })();
  }, [extractTerms, recordIds, planetId]);

  const toggle = (i: number) => setPicked(prev => {
    const next = new Set(prev);
    if (next.has(i)) next.delete(i); else next.add(i);
    return next;
  });

  const save = async () => {
    setStatus('saving');
    setError('');
    try {
      for (const i of [...picked].sort((a, b) => a - b)) {
        await addTerm(planetId, { ...candidates[i], moonId });
        // Saved ones are unticked at once, so trying again after a failure adds no duplicates.
        setPicked(prev => { const next = new Set(prev); next.delete(i); return next; });
      }
      onClose();
    } catch (cause) {
      setError(requestErrorMessage(cause, '용어를 저장하지 못했습니다.'));
      setStatus('ready');
    }
  };

  return (
    <div className="fixed inset-0 z-[700] flex items-center justify-center bg-base/75 backdrop-blur-md" onMouseDown={() => status !== 'saving' && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="extract-title" onMouseDown={e => e.stopPropagation()} className="flex max-h-[85vh] w-[min(92vw,40rem)] flex-col rounded-3xl border border-white/10 bg-[#070b16]/95 p-7">
        <h2 id="extract-title" className="text-xl text-white">용어장에 넣을 용어 고르기</h2>
        <p className="mt-1 text-sm text-white/70">AI가 {recordIds.length > 1 ? `기록 ${recordIds.length}개` : '이 기록'}에서 찾은 후보예요. 이미 용어장에 있는 건 뺐고, 고른 것만 이 행성의 용어장에 들어가요.</p>

        <div className="custom-scrollbar mt-5 flex-1 overflow-y-auto">
          {status === 'loading' && <p className="py-10 text-center text-white/72">기록을 읽고 용어를 찾는 중…{recordIds.length > 1 && ` (${progress}/${recordIds.length})`}</p>}
          {status === 'ready' && candidates.length === 0 && <p className="py-10 text-center text-white/72">새로 넣을 용어가 없어요.</p>}
          {status === 'error' && <p role="alert" className="py-6 text-danger">{error}</p>}
          {(status === 'ready' || status === 'saving') && (
            <ul className="flex flex-col gap-1.5">
              {candidates.map((candidate, i) => (
                <li key={`${candidate.term}-${i}`}>
                  <label className={`flex cursor-pointer gap-3 rounded-xl border px-4 py-3 transition-colors ${picked.has(i) ? 'border-white/25 bg-white/[0.05]' : 'border-white/[0.06] opacity-60'}`}>
                    <input type="checkbox" checked={picked.has(i)} onChange={() => toggle(i)} className="mt-1 accent-[var(--accent)]" />
                    <span>
                      <span className="block text-white">{candidate.term}</span>
                      <span className="block text-sm text-white/78">{candidate.definition}</span>
                      {candidate.example && <span className="mt-1 block text-sm text-white/60">{candidate.example}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>

        {status !== 'error' && error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} disabled={status === 'saving'} className="rounded-lg px-4 py-2 text-sm text-white/72 hover:text-white">닫기</button>
          {(status === 'ready' || status === 'saving') && (
            <button onClick={() => void save()} disabled={picked.size === 0 || status === 'saving'} className="rounded-lg bg-hologram-cyan px-5 py-2 text-sm font-medium text-black disabled:opacity-30">
              {status === 'saving' ? '저장 중…' : `${picked.size}개 넣기`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
