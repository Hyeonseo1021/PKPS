import { useEffect, useRef, useState } from 'react';
import { useAppStore, type TermDraft } from '../store/appStore';
import { requestErrorMessage } from '../utils/apiError';

/** AI suggests glossary terms from a record; the learner keeps only the ones they pick. */
export const TermExtractModal = ({ recordId, planetId, moonId, onClose }: { recordId: string; planetId: string; moonId: string; onClose: () => void }) => {
  const extractTerms = useAppStore(s => s.extractTerms);
  const addTerm = useAppStore(s => s.addTerm);
  const [status, setStatus] = useState<'loading' | 'ready' | 'saving' | 'error'>('loading');
  const [candidates, setCandidates] = useState<TermDraft[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [error, setError] = useState('');
  const requested = useRef(false);

  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    extractTerms(recordId)
      .then(found => {
        setCandidates(found);
        setPicked(new Set(found.map((_, i) => i)));
        setStatus('ready');
      })
      .catch(cause => {
        setError(requestErrorMessage(cause, '용어를 뽑지 못했습니다. LM Studio 서버를 확인해 주세요.'));
        setStatus('error');
      });
  }, [extractTerms, recordId]);

  const toggle = (i: number) => setPicked(prev => {
    const next = new Set(prev);
    if (next.has(i)) next.delete(i); else next.add(i);
    return next;
  });

  const save = async () => {
    setStatus('saving');
    setError('');
    try {
      for (const i of [...picked].sort((a, b) => a - b)) await addTerm(planetId, { ...candidates[i], moonId, sourceRecordId: recordId });
      onClose();
    } catch (cause) {
      setError(requestErrorMessage(cause, '용어를 저장하지 못했습니다.'));
      setStatus('ready');
    }
  };

  return (
    <div className="fixed inset-0 z-[700] flex items-center justify-center bg-base/75 backdrop-blur-md" onMouseDown={() => status !== 'saving' && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="extract-title" onMouseDown={e => e.stopPropagation()} className="flex max-h-[85vh] w-[min(92vw,40rem)] flex-col rounded-2xl border border-white/10 bg-panel p-7">
        <h2 id="extract-title" className="text-xl text-white">용어장에 넣을 용어 고르기</h2>
        <p className="mt-1 text-sm text-white/50">AI가 이 기록에서 찾은 후보예요. 고른 것만 이 행성의 용어장에 들어가요.</p>

        <div className="custom-scrollbar mt-5 flex-1 overflow-y-auto">
          {status === 'loading' && <p className="py-10 text-center text-white/55">기록을 읽고 용어를 찾는 중…</p>}
          {status === 'error' && <p role="alert" className="py-6 text-danger">{error}</p>}
          {(status === 'ready' || status === 'saving') && (
            <ul className="flex flex-col gap-1.5">
              {candidates.map((candidate, i) => (
                <li key={`${candidate.term}-${i}`}>
                  <label className={`flex cursor-pointer gap-3 rounded-xl border px-4 py-3 transition-colors ${picked.has(i) ? 'border-white/25 bg-white/[0.05]' : 'border-white/[0.06] opacity-60'}`}>
                    <input type="checkbox" checked={picked.has(i)} onChange={() => toggle(i)} className="mt-1 accent-[var(--accent)]" />
                    <span>
                      <span className="block text-white">{candidate.term}</span>
                      <span className="block text-sm text-white/60">{candidate.definition}</span>
                      {candidate.example && <span className="mt-1 block text-sm text-white/40">{candidate.example}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>

        {status !== 'error' && error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} disabled={status === 'saving'} className="rounded-lg px-4 py-2 text-sm text-white/55 hover:text-white">닫기</button>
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
