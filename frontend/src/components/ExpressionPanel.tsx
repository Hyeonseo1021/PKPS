import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { inGlossary, termDraftOf, type Expression } from '../utils/expressions';
import { getStudyLanguage } from '../utils/languages';
import { ListenButton } from './ListenButton';

const SOURCE = { call: '외계인 전화', talk: '발표 연습' } as const;
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' }) : '');

/** A study-language planet's expression notebook: every correction the alien and the presentation
 *  review gave, to look over, hear, quiz yourself on (natural one hidden) and add to the glossary. */
export const ExpressionPanel = ({ planetId, language }: { planetId: string; language?: string }) => {
  const profileId = useAppStore(s => s.profileId);
  const terms = useAppStore(s => s.terms).filter(t => t.planetId === planetId);
  const addTerm = useAppStore(s => s.addTerm);
  const [items, setItems] = useState<Expression[] | null>(null);
  const [error, setError] = useState('');
  const [hide, setHide] = useState(false);
  const [shown, setShown] = useState<Set<string>>(new Set());
  const busy = useRef(false);
  const speechTag = getStudyLanguage(language).speechTag;

  useEffect(() => {
    // Remounted per planet (key), so it starts empty without resetting here.
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/expressions/?planetId=${encodeURIComponent(planetId)}`, { headers: profileHeaders(profileId) });
        const data = await readApiResponse<Expression[]>(res, '표현 노트를 불러오지 못했습니다.');
        if (!cancelled) setItems(data);
      } catch (cause) {
        if (!cancelled) { setItems([]); setError(requestErrorMessage(cause, '표현 노트를 불러오지 못했습니다. 백엔드 연결을 확인해 주세요.')); }
      }
    })();
    return () => { cancelled = true; };
  }, [planetId, profileId]);

  const add = async (list: Expression[]) => {
    if (busy.current || list.length === 0) return;
    busy.current = true;
    setError('');
    try {
      for (const item of list) await addTerm(planetId, termDraftOf(item));
    } catch (cause) {
      setError(requestErrorMessage(cause, '용어장에 넣지 못했습니다.'));
    } finally {
      busy.current = false;
    }
  };

  if (items === null) return <p className="px-1 py-6 text-sm text-white/60">표현 노트를 불러오는 중…</p>;
  const notAdded = items.filter(item => !inGlossary(item, terms));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-white/70">고친 표현 {items.length}개 · 용어장에 없는 것 {notAdded.length}개</p>
        {items.length > 0 && (
          <button
            onClick={() => { setHide(h => !h); setShown(new Set()); }}
            className={`rounded-lg border px-3 py-1.5 text-sm transition-colors ${hide ? 'border-hologram-cyan/50 text-hologram-cyan' : 'border-white/15 text-white/85 hover:bg-white/[0.06]'}`}
          >
            {hide ? '모두 보기' : '고친 표현 가리기'}
          </button>
        )}
        {notAdded.length > 1 && (
          <button onClick={() => void add(notAdded)} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white/85 hover:bg-white/[0.06]">
            모두 용어장에 넣기
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {items.length === 0 && !error && (
        <p className="rounded-xl border border-dashed border-white/[0.12] px-4 py-6 text-sm leading-6 text-white/70">
          아직 고친 표현이 없어요. 외계인 전화나 발표 연습에서 이 언어로 답하면, AI가 고쳐 준 표현이 여기 모여요.
        </p>
      )}
      <ul className="flex flex-col gap-1.5">
        {items.map(item => {
          const covered = hide && !shown.has(item.id);
          const added = inGlossary(item, terms);
          return (
            <li key={item.id} className="rounded-xl border border-white/[0.06] px-4 py-3">
              <p className="text-sm text-white/60 line-through decoration-white/30">{item.wrong}</p>
              {covered ? (
                <button
                  onClick={() => setShown(s => new Set(s).add(item.id))}
                  className="mt-1 w-full rounded-lg border border-dashed border-white/20 py-2 text-sm text-white/70 hover:border-white/40 hover:text-white"
                >
                  자연스럽게 말하면? 떠올린 뒤 눌러서 확인
                </button>
              ) : (
                <>
                  <p className="mt-1 text-white">{item.right}</p>
                  {item.note && <p className="mt-0.5 text-sm text-white/65">{item.note}</p>}
                </>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="mr-auto text-xs text-white/50">{[SOURCE[item.source], item.topic, day(item.date)].filter(Boolean).join(' · ')}</span>
                {!covered && <ListenButton text={item.right} speechTag={speechTag} />}
                {added ? (
                  <span className="text-sm text-white/55">용어장에 있음</span>
                ) : (
                  <button onClick={() => void add([item])} className="rounded-full border border-white/15 px-3.5 py-1.5 text-sm text-white/85 hover:border-hologram-cyan/50 hover:text-hologram-cyan">
                    용어장에 넣기
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
