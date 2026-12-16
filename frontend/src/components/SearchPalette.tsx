import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { API_BASE } from '../utils/api';
import { isMemo } from '../utils/records';
import { highlightParts, resultCount, type RecordHit, type SearchResult, type TermHit } from '../utils/search';

const Highlighted = ({ text, query }: { text: string; query: string }) => (
  <>
    {highlightParts(text, query).map((part, index) => part.hit
      ? <mark key={index} className="rounded-sm bg-hologram-blue/25 px-0.5 text-white">{part.text}</mark>
      : <span key={index}>{part.text}</span>)}
  </>
);

/** Search every record and glossary term at once (Ctrl+K). */
export const SearchPalette = () => {
  const isOpen = useAppStore(s => s.isSearchOpen);
  return isOpen ? <SearchPaletteContent /> : null;
};

const SearchPaletteContent = () => {
  const profileId = useAppStore(s => s.profileId);
  const setSearchOpen = useAppStore(s => s.setSearchOpen);
  const openRecord = useAppStore(s => s.openRecord);
  const setSelectedPlanetId = useAppStore(s => s.setSelectedPlanetId);

  const [query, setQuery] = useState('');
  const [result, setResult] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const trimmed = query.trim();

  useEffect(() => {
    if (!trimmed || !profileId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`${API_BASE}/search/?${new URLSearchParams({ q: trimmed })}`, {
          headers: { 'X-Profile-Id': profileId }, signal: controller.signal,
        });
        const data = await readApiResponse<SearchResult>(res, '검색하지 못했습니다.');
        setResult(data);
        setActive(0);
        setError('');
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(requestErrorMessage(cause, '검색하지 못했습니다. 백엔드 연결을 확인해 주세요.'));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [trimmed, profileId]);

  // Results for an older query stay hidden until the new ones arrive.
  const shown = result && trimmed && result.query === trimmed ? result : null;
  const total = resultCount(shown);
  const close = () => setSearchOpen(false);

  const openRecordHit = (hit: RecordHit) => openRecord({ id: hit.id, moonId: hit.moonId, planetId: hit.planetId });
  const openTermHit = (hit: TermHit) => {
    if (hit.sourceRecordId && hit.moonId) {
      openRecord({ id: hit.sourceRecordId, moonId: hit.moonId, planetId: hit.planetId });
    } else {
      setSelectedPlanetId(hit.planetId);
      close();
    }
  };
  const choose = (index: number) => {
    if (!shown) return;
    if (index < shown.records.length) openRecordHit(shown.records[index]);
    else if (shown.terms[index - shown.records.length]) openTermHit(shown.terms[index - shown.records.length]);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') close();
    else if (event.key === 'ArrowDown' && total) { event.preventDefault(); setActive(i => (i + 1) % total); }
    else if (event.key === 'ArrowUp' && total) { event.preventDefault(); setActive(i => (i - 1 + total) % total); }
    else if (event.key === 'Enter' && total) { event.preventDefault(); choose(active); }
  };

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const rowClass = (index: number) =>
    `flex w-full flex-col gap-1 rounded-xl px-4 py-3 text-left transition-colors ${index === active ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'}`;

  return (
    <div className="fixed inset-0 z-[12000] flex items-start justify-center bg-base/70 pt-[12vh] backdrop-blur-md pointer-events-auto" onMouseDown={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="전체 검색"
        onMouseDown={e => e.stopPropagation()}
        onKeyDown={onKeyDown}
        className="flex max-h-[72vh] w-[min(92vw,46rem)] flex-col overflow-hidden rounded-2xl border border-white/10 bg-panel shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-white/[0.07] px-5">
          <input
            autoFocus
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="기록, 메모, 용어를 한 번에 찾기"
            aria-label="검색어"
            className="h-16 flex-1 bg-transparent text-lg text-white outline-none placeholder:text-white/45"
          />
          {loading && <span className="text-sm text-white/60">찾는 중…</span>}
          <kbd className="rounded-md border border-white/10 px-2 py-0.5 text-xs text-white/60">Esc</kbd>
        </div>

        <div ref={listRef} className="custom-scrollbar flex-1 overflow-y-auto p-2">
          {error && <p role="alert" className="px-4 py-3 text-sm text-danger">{error}</p>}
          {!trimmed && (
            <p className="px-4 py-6 text-sm leading-6 text-white/65">
              제목, 본문, 요약, 용어 뜻까지 모든 행성에서 찾아요. 단어 일부만 쳐도 돼요.
            </p>
          )}
          {shown && total === 0 && (
            <p className="px-4 py-6 text-sm text-white/65">"{trimmed}"이(가) 들어간 기록이나 용어가 없어요.</p>
          )}

          {shown && shown.records.length > 0 && (
            <section>
              <h2 className="px-4 pb-1 pt-3 text-xs text-white/60">기록 {shown.records.length}</h2>
              {shown.records.map((hit, index) => (
                <button key={hit.id} data-index={index} onMouseEnter={() => setActive(index)} onClick={() => openRecordHit(hit)} className={rowClass(index)}>
                  <span className="flex items-center gap-2">
                    <span className="truncate text-white"><Highlighted text={hit.title} query={trimmed} /></span>
                    {isMemo(hit) && <span className="shrink-0 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-xs text-white/72">메모</span>}
                    {hit.match === 'meaning' && <span className="shrink-0 rounded-md bg-hologram-blue/15 px-1.5 py-0.5 text-xs text-hologram-blue">뜻이 비슷함</span>}
                    <span className="ml-auto shrink-0 text-xs text-white/55">{hit.planetName} › {hit.moonName}</span>
                  </span>
                  {hit.snippet && <span className="line-clamp-2 text-sm leading-6 text-white/72"><Highlighted text={hit.snippet} query={trimmed} /></span>}
                </button>
              ))}
            </section>
          )}

          {shown && shown.terms.length > 0 && (
            <section>
              <h2 className="px-4 pb-1 pt-3 text-xs text-white/60">용어 {shown.terms.length}</h2>
              {shown.terms.map((hit, offset) => {
                const index = shown.records.length + offset;
                return (
                  <button key={hit.id} data-index={index} onMouseEnter={() => setActive(index)} onClick={() => openTermHit(hit)} className={rowClass(index)}>
                    <span className="flex items-center gap-2">
                      <span className="text-white"><Highlighted text={hit.term} query={trimmed} /></span>
                      <span className="ml-auto shrink-0 text-xs text-white/55">{hit.planetName} 용어장</span>
                    </span>
                    <span className="line-clamp-2 text-sm leading-6 text-white/72"><Highlighted text={hit.definition} query={trimmed} /></span>
                  </button>
                );
              })}
            </section>
          )}
        </div>

        {shown && !shown.semantic && total > 0 && (
          <p className="border-t border-white/[0.07] px-5 py-3 text-xs text-white/55">
            지금은 단어가 들어간 것만 찾아요. LM Studio에서 한국어를 아는 임베딩 모델(bge-m3, multilingual-e5)을 받으면 뜻이 비슷한 기록도 함께 찾아요.
          </p>
        )}
      </div>
    </div>
  );
};
