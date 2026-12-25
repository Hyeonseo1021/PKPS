import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage, requireApiSuccess } from '../utils/apiError';
import { relationGroups, type ConceptDetail, type ConceptKind } from '../utils/concepts';

/** One concept: how well it is known, the notes and cards about it, and how it relates to others.
 *  Relations can be added or removed, the concept renamed, folded into another, or deleted. */
export const ConceptPage = () => {
  const conceptId = useAppStore(s => s.openConceptId);
  const openConcept = useAppStore(s => s.openConcept);
  const openRecord = useAppStore(s => s.openRecord);
  const graph = useAppStore(s => s.conceptGraph);
  const fetchConceptGraph = useAppStore(s => s.fetchConceptGraph);
  const profileId = useAppStore(s => s.profileId);
  const [detail, setDetail] = useState<ConceptDetail | null>(null);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ other: string; kind: ConceptKind; outgoing: boolean } | null>(null);
  const [mergeInto, setMergeInto] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async (id: string) => {
    try {
      const res = await fetch(`${API_BASE}/concepts/${encodeURIComponent(id)}`, { headers: profileHeaders(profileId) });
      const loaded = await readApiResponse<ConceptDetail>(res, '개념을 불러오지 못했습니다.');
      if (useAppStore.getState().openConceptId !== id) return;  // another concept was opened meanwhile
      setDetail(loaded);
      setError('');
    } catch (cause) {
      setError(requestErrorMessage(cause, '개념을 불러오지 못했습니다.'));
    }
  }, [profileId]);

  useEffect(() => {
    if (!conceptId) return;
    let cancelled = false;
    void (async () => { if (!cancelled) await load(conceptId); })();
    return () => { cancelled = true; };
  }, [conceptId, load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && conceptId) openConcept(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [conceptId, openConcept]);

  if (!conceptId) return null;
  const close = () => { openConcept(null); setDetail(null); setRenaming(null); setAdding(null); setConfirmDelete(false); setMergeInto(''); };
  const act = async (run: () => Promise<Response>, after: () => void = () => void load(conceptId)) => {
    setError('');
    try {
      await requireApiSuccess(await run(), '바꾸지 못했습니다.');
      await fetchConceptGraph();
      after();
    } catch (cause) {
      setError(requestErrorMessage(cause, '바꾸지 못했습니다. 백엔드 연결을 확인해 주세요.'));
    }
  };
  const json = (method: string, body: unknown): RequestInit => ({ method, headers: profileHeaders(profileId, true), body: JSON.stringify(body) });
  const others = (graph?.concepts ?? []).filter(c => c.id !== conceptId).sort((a, b) => a.name.localeCompare(b.name));
  const mastery = detail && detail.records.length ? Math.round(detail.records.reduce((s, r) => s + (r.understanding ?? 0), 0) / detail.records.length) : null;

  // On the page itself, above the HUD and every other layer.
  return createPortal(
    <div className="fixed inset-0 z-[960] flex items-center justify-center bg-black/70 backdrop-blur-sm pointer-events-auto" onClick={close}>
      <div role="dialog" aria-label="개념" className="custom-scrollbar max-h-[90vh] w-[min(94vw,46rem)] overflow-y-auto rounded-3xl border border-white/10 bg-[#070b16]/95 p-7 shadow-2xl" onClick={e => e.stopPropagation()}>
        {!detail ? <p className="text-white/65">{error || '불러오는 중…'}</p> : (
          <>
            <p className="text-sm text-hologram-cyan">개념</p>
            {renaming !== null ? (
              <div className="mt-1 flex gap-2">
                <input autoFocus value={renaming} onChange={e => setRenaming(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-white/20 bg-black/30 px-3 py-2 text-2xl text-white outline-none" />
                <button onClick={() => renaming.trim() && void act(() => fetch(`${API_BASE}/concepts/${conceptId}`, json('PUT', { name: renaming.trim() })), () => { setRenaming(null); void load(conceptId); })} className="rounded-lg bg-hologram-cyan px-4 text-sm font-medium text-black">저장</button>
                <button onClick={() => setRenaming(null)} className="px-2 text-sm text-white/70">취소</button>
              </div>
            ) : (
              <h2 className="mt-1 flex items-baseline gap-3 text-3xl text-white">
                {detail.name}
                <button onClick={() => setRenaming(detail.name)} className="text-sm text-white/50 underline underline-offset-4 hover:text-white">이름 바꾸기</button>
              </h2>
            )}
            {detail.aliases && detail.aliases.length > 0 && <p className="mt-1 text-sm text-white/55">다른 이름: {detail.aliases.join(', ')}</p>}
            {detail.description && <p className="mt-3 leading-7 text-white/85">{detail.description}</p>}
            <p className="mt-3 text-sm text-white/70">
              {mastery !== null ? <>이해도 <span className="text-white">{mastery}%</span> · </> : null}기록 {detail.records.length}개 · 용어 {detail.terms.length}개
            </p>
            {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}

            {detail.records.length > 0 && (
              <section className="mt-6">
                <h3 className="text-sm text-white/60">이 개념을 다룬 기록</h3>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {detail.records.map(r => (
                    <li key={r.id}>
                      <button onClick={() => { close(); openRecord({ id: r.id, moonId: r.moonId, planetId: r.planetId }); }} className="flex w-full items-baseline justify-between gap-3 rounded-lg border border-white/[0.07] px-3 py-2 text-left hover:border-white/20">
                        <span className="truncate text-white">{r.title}<span className="ml-2 text-xs text-white/45">{r.planet} · {r.moon}</span></span>
                        <span className={`shrink-0 text-sm tabular-nums ${r.understanding < 60 ? 'text-danger' : 'text-white/65'}`}>{r.understanding}%</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {detail.terms.length > 0 && (
              <section className="mt-5">
                <h3 className="text-sm text-white/60">용어 카드</h3>
                <ul className="mt-2 flex flex-col gap-1 text-sm">
                  {detail.terms.map(t => <li key={t.id} className="text-white/85">{t.term} <span className="text-white/55">— {t.definition}</span></li>)}
                </ul>
              </section>
            )}

            <section className="mt-6">
              <div className="flex items-center justify-between">
                <h3 className="text-sm text-white/60">다른 개념과의 관계</h3>
                {!adding && others.length > 0 && <button onClick={() => setAdding({ other: others[0].id, kind: 'prerequisite', outgoing: false })} className="text-sm text-white/70 underline underline-offset-4 hover:text-white">관계 추가</button>}
              </div>
              {adding && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-white/[0.1] p-3 text-sm">
                  <select value={adding.other} onChange={e => setAdding({ ...adding, other: e.target.value })} className="rounded-md border border-white/15 bg-black/40 px-2 py-1 text-white">
                    {others.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                  <span className="text-white/60">은(는) 이 개념의</span>
                  <select value={`${adding.kind}:${adding.outgoing}`} onChange={e => { const [kind, out] = e.target.value.split(':'); setAdding({ ...adding, kind: kind as ConceptKind, outgoing: out === 'true' }); }} className="rounded-md border border-white/15 bg-black/40 px-2 py-1 text-white">
                    <option value="prerequisite:false">먼저 알아야 할 것</option>
                    <option value="prerequisite:true">바탕으로 배우는 것</option>
                    <option value="is_a:true">더 넓은 개념</option>
                    <option value="is_a:false">세부 종류</option>
                    <option value="part_of:true">속한 곳</option>
                    <option value="part_of:false">구성 요소</option>
                    <option value="contrasts:true">헷갈리기 쉬운 것</option>
                    <option value="related:true">관련 개념</option>
                  </select>
                  <button
                    onClick={() => void act(() => fetch(`${API_BASE}/concepts/links`, json('POST', adding.outgoing
                      ? { from: conceptId, to: adding.other, kind: adding.kind } : { from: adding.other, to: conceptId, kind: adding.kind })), () => { setAdding(null); void load(conceptId); })}
                    className="rounded-md bg-hologram-cyan px-3 py-1 font-medium text-black"
                  >
                    추가
                  </button>
                  <button onClick={() => setAdding(null)} className="text-white/60">취소</button>
                </div>
              )}
              {relationGroups(detail.links).map(group => (
                <div key={group.title} className="mt-3">
                  <p className="text-xs text-white/50">{group.title}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {group.items.map(n => (
                      <span key={`${n.id}:${n.kind}:${n.outgoing}`} className="inline-flex items-center gap-1 rounded-md border border-white/[0.12] pl-2.5 text-sm">
                        <button onClick={() => openConcept(n.id)} className="py-1 text-white/90 hover:text-white">{n.name}</button>
                        <button
                          onClick={() => void act(() => fetch(`${API_BASE}/concepts/links/${n.outgoing ? conceptId : n.id}/${n.outgoing ? n.id : conceptId}/${n.kind}`, { method: 'DELETE', headers: profileHeaders(profileId) }))}
                          aria-label="관계 지우기" title="관계 지우기" className="px-2 py-1 text-white/40 hover:text-danger"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              {detail.links.length === 0 && !adding && <p className="mt-2 text-sm text-white/55">아직 이어진 개념이 없어요. 기록에서 개념을 뽑거나 직접 관계를 추가해 보세요.</p>}
            </section>

            <section className="mt-7 flex flex-wrap items-center gap-3 border-t border-white/[0.07] pt-5 text-sm">
              {others.length > 0 && (
                <>
                  <span className="text-white/60">같은 개념이면 합치기:</span>
                  <select value={mergeInto} onChange={e => setMergeInto(e.target.value)} className="rounded-md border border-white/15 bg-black/40 px-2 py-1 text-white">
                    <option value="">고르기</option>
                    {others.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                  <button disabled={!mergeInto} onClick={() => void act(() => fetch(`${API_BASE}/concepts/${conceptId}/merge`, json('POST', { intoId: mergeInto })), () => { const into = mergeInto; setMergeInto(''); openConcept(into); })} className="rounded-md border border-white/20 px-3 py-1 text-white disabled:opacity-30">합치기</button>
                </>
              )}
              <span className="flex-1" />
              {confirmDelete ? (
                <>
                  <span className="text-white/75">개념만 지워요(기록은 그대로)</span>
                  <button onClick={() => void act(() => fetch(`${API_BASE}/concepts/${conceptId}`, { method: 'DELETE', headers: profileHeaders(profileId) }), close)} className="rounded-md px-3 py-1 text-danger hover:bg-danger/10">지우기</button>
                  <button onClick={() => setConfirmDelete(false)} className="text-white/60">취소</button>
                </>
              ) : (
                <button onClick={() => setConfirmDelete(true)} className="text-white/55 hover:text-danger">개념 지우기</button>
              )}
            </section>
            <div className="mt-5 flex justify-end">
              <button onClick={close} className="rounded-lg border border-white/15 px-5 py-2 text-sm text-white/85 hover:bg-white/[0.06]">닫기</button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};
