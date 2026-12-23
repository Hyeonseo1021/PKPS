import { useRef, useState } from 'react';
import { useAppStore, type Term } from '../store/appStore';
import { requestErrorMessage } from '../utils/apiError';
import { useArmed } from '../utils/useArmed';
import { isTermDue } from '../utils/practice';

/** A planet's glossary: add, search, edit and delete terms. */
export const GlossaryPanel = ({ planetId }: { planetId: string }) => {
  const terms = useAppStore(s => s.terms).filter(t => t.planetId === planetId);
  const addTerm = useAppStore(s => s.addTerm);
  const updateTerm = useAppStore(s => s.updateTerm);
  const deleteTerm = useAppStore(s => s.deleteTerm);

  const [now] = useState(Date.now);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const busy = useRef(false);

  const visible = terms.filter(t => !query.trim() || `${t.term} ${t.definition}`.toLowerCase().includes(query.trim().toLowerCase()));
  const dueCount = terms.filter(t => isTermDue(t, now)).length;

  const run = async (work: () => Promise<void>, done: () => void, fallback: string) => {
    if (busy.current) return;
    busy.current = true;
    setError('');
    try {
      await work();
      done();
    } catch (cause) {
      setError(requestErrorMessage(cause, fallback));
    } finally {
      busy.current = false;
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={`용어 ${terms.length}개 검색`}
          className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-white/45 focus:border-white/25"
        />
        <button onClick={() => { setAdding(true); setEditingId(null); }} className="shrink-0 rounded-lg border border-white/15 px-3 py-2 text-sm text-white/90 hover:bg-white/[0.06]">용어 추가</button>
      </div>
      {terms.length > 0 && <p className="text-sm text-white/65">외울 차례인 카드 {dueCount}장</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      {adding && (
        <TermForm
          onCancel={() => setAdding(false)}
          onSave={draft => run(() => addTerm(planetId, draft), () => setAdding(false), '용어를 저장하지 못했습니다.')}
        />
      )}

      {visible.length === 0 && !adding && (
        <p className="rounded-xl border border-dashed border-white/[0.12] px-4 py-6 text-sm leading-6 text-white/70">
          {terms.length ? '찾는 용어가 없어요.' : '아직 용어가 없어요. 직접 추가하거나, 기록 화면의 "용어 뽑기"로 AI에게 후보를 받아 보세요.'}
        </p>
      )}

      <ul className="flex flex-col gap-1.5">
        {visible.map(term => (
          <li key={term.id}>
            {editingId === term.id ? (
              <TermForm
                initial={term}
                onCancel={() => setEditingId(null)}
                onDelete={() => run(() => deleteTerm(term.id), () => setEditingId(null), '용어를 지우지 못했습니다.')}
                onSave={draft => run(() => updateTerm(term.id, draft), () => setEditingId(null), '용어를 수정하지 못했습니다.')}
              />
            ) : (
              <button onClick={() => { setEditingId(term.id); setAdding(false); }} className="w-full rounded-xl border border-white/[0.06] px-4 py-3 text-left transition-colors hover:border-white/20 hover:bg-white/[0.03]">
                <span className="block text-white">{term.term}</span>
                <span className="mt-0.5 line-clamp-2 block text-sm text-white/72">{term.definition}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

const TermForm = ({ initial, onSave, onCancel, onDelete }: {
  initial?: Pick<Term, 'term' | 'definition' | 'example'>;
  onSave: (draft: { term: string; definition: string; example: string }) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) => {
  const [term, setTerm] = useState(initial?.term ?? '');
  const { armed, press } = useArmed();
  const [definition, setDefinition] = useState(initial?.definition ?? '');
  const [example, setExample] = useState(initial?.example ?? '');
  const field = 'w-full rounded-lg border border-white/[0.08] bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-white/45 focus:border-white/25';
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-white/15 bg-white/[0.03] p-3">
      <input autoFocus value={term} onChange={e => setTerm(e.target.value)} placeholder="용어" className={field} />
      <textarea value={definition} onChange={e => setDefinition(e.target.value)} placeholder="뜻" rows={2} className={`${field} resize-none`} />
      <input value={example} onChange={e => setExample(e.target.value)} placeholder="예시나 예문 (선택)" className={field} />
      <div className="flex items-center justify-between">
        {onDelete ? <button onClick={() => press('term', onDelete)} className={`text-sm hover:text-danger ${armed ? 'text-danger' : 'text-white/60'}`}>{armed ? '한 번 더 누르면 지워요' : '삭제'}</button> : <span />}
        <div className="flex gap-2">
          <button onClick={onCancel} className="rounded-lg px-3 py-1.5 text-sm text-white/72 hover:text-white">취소</button>
          <button onClick={() => onSave({ term: term.trim(), definition: definition.trim(), example: example.trim() })} disabled={!term.trim() || !definition.trim()} className="rounded-lg bg-hologram-cyan px-4 py-1.5 text-sm font-medium text-black disabled:opacity-30">저장</button>
        </div>
      </div>
    </div>
  );
};
