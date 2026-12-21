import { useEffect, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage, requireApiSuccess } from '../utils/apiError';
import { byKind, type SavedSupply } from '../utils/exploration';
import { ProbeLaunchModal } from './ProbeLaunchModal';

/** A moon's supply box: study material the probe brought back, to open, tick off or throw out. */
export const SupplyBox = ({ planetId, moonId }: { planetId: string; moonId: string }) => {
  const profileId = useAppStore(s => s.profileId);
  const version = useAppStore(s => s.suppliesVersion);
  const probeOut = useAppStore(s => s.probe !== null);
  const [items, setItems] = useState<SavedSupply[] | null>(null);
  const [error, setError] = useState('');
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/exploration/box?moonId=${encodeURIComponent(moonId)}`, { headers: profileHeaders(profileId) });
        const data = await readApiResponse<SavedSupply[]>(res, '자료함을 불러오지 못했습니다.');
        if (!cancelled) { setItems(data); setError(''); }
      } catch (cause) {
        if (!cancelled) { setItems([]); setError(requestErrorMessage(cause, '자료함을 불러오지 못했습니다. 백엔드 연결을 확인해 주세요.')); }
      }
    })();
    return () => { cancelled = true; };
  }, [moonId, profileId, version]);

  const change = async (item: SavedSupply, remove: boolean) => {
    setError('');
    try {
      const res = await fetch(`${API_BASE}/exploration/box/${item.id}`, remove
        ? { method: 'DELETE', headers: profileHeaders(profileId) }
        : { method: 'PUT', headers: profileHeaders(profileId, true), body: JSON.stringify({ done: !item.done }) });
      await requireApiSuccess(res, '자료함을 바꾸지 못했습니다.');
      setItems(list => (list ?? []).flatMap(i => (i.id !== item.id ? [i] : remove ? [] : [{ ...i, done: !i.done }])));
    } catch (cause) {
      setError(requestErrorMessage(cause, '자료함을 바꾸지 못했습니다. 백엔드 연결을 확인해 주세요.'));
    }
  };

  const left = (items ?? []).filter(i => !i.done).length;
  return (
    <section className="mt-14">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg text-white">보급품 자료함 {items && items.length > 0 && <span className="ml-1 text-sm text-white/55">안 본 것 {left}개</span>}</h2>
        <button
          onClick={() => setLaunching(true)}
          disabled={probeOut}
          className="rounded-lg border border-white/15 px-4 py-2 text-sm text-white/88 transition-colors hover:bg-white/[0.06] disabled:opacity-40"
          title={probeOut ? '탐사선이 아직 탐사 중이에요' : undefined}
        >
          🛰 보급품 탐사 보내기
        </button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      {items && items.length === 0 && !error && (
        <p className="mt-4 rounded-2xl border border-dashed border-white/[0.12] px-6 py-8 text-white/70">
          아직 보급품이 없어요. 탐사선을 보내면 이 주제를 공부할 논문·강의 영상·블로그·공식 문서·GitHub 예제를 찾아와요.
        </p>
      )}
      {byKind(items ?? []).map(group => (
        <div key={group.kind} className="mt-5">
          <h3 className="text-sm text-white/60">{group.label}</h3>
          <ul className="mt-2 grid gap-2 xl:grid-cols-2">
            {group.items.map(item => (
              <li key={item.id} className={`flex gap-3 rounded-2xl border border-white/[0.08] p-4 ${item.done ? 'opacity-55' : ''}`}>
                <input type="checkbox" checked={item.done} onChange={() => void change(item, false)} aria-label="봤어요" title="봤어요" className="mt-1.5 h-4 w-4 shrink-0 accent-[var(--accent)]" />
                <div className="min-w-0 flex-1">
                  <a href={item.url} target="_blank" rel="noreferrer" className="text-white underline decoration-white/25 underline-offset-4 hover:decoration-white">{item.title}</a>
                  <p className="mt-0.5 text-xs text-white/50">{[item.source, item.meta].filter(Boolean).join(' · ')}</p>
                  {(item.reason || item.summary) && <p className="mt-1.5 line-clamp-2 text-sm leading-6 text-white/72">{item.reason || item.summary}</p>}
                </div>
                <button onClick={() => void change(item, true)} aria-label="자료함에서 빼기" title="빼기" className="shrink-0 self-start px-1 text-white/45 hover:text-danger">×</button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {launching && <ProbeLaunchModal planetId={planetId} moonId={moonId} onClose={() => setLaunching(false)} />}
    </section>
  );
};
