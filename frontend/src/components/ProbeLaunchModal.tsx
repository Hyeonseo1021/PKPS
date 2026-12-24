import { useState } from 'react';
import { useAppStore } from '../store/appStore';
import { SUPPLY_KINDS, type SupplyKind } from '../utils/exploration';
import { missesFromItems } from '../utils/spaceEvents';
import { findWeakSpots } from '../utils/weakSpots';

/** Where to send the probe: unexplored moons of a planet, or supplies for one of its moons. */
export const ProbeLaunchModal = ({ planetId, moonId, onClose }: { planetId: string; moonId?: string; onClose: () => void }) => {
  const planet = useAppStore(s => s.planets.find(p => p.id === planetId));
  const busy = useAppStore(s => s.probe !== null);
  const launchProbe = useAppStore(s => s.launchProbe);
  const records = useAppStore(s => s.knowledgeRecords);
  const terms = useAppStore(s => s.terms);
  const [now] = useState(Date.now);
  const [mission, setMission] = useState<'moons' | 'supplies' | 'weak'>(moonId ? 'supplies' : 'moons');
  const [target, setTarget] = useState(moonId ?? planet?.moons[0]?.id ?? '');
  const [kinds, setKinds] = useState<SupplyKind[]>(SUPPLY_KINDS.map(k => k.kind));
  if (!planet) return null;

  // This planet's weak spots, the same way the sidebar finds them; the weakest five go.
  const moonIds = new Set(planet.moons.map(m => m.id));
  const planetRecords = records.filter(r => moonIds.has(r.moonId));
  const planetTerms = terms.filter(t => t.planetId === planetId);
  const weak = findWeakSpots(planetRecords, planetTerms, missesFromItems(planetRecords, planetTerms), now, 5);

  const canLaunch = !busy && (mission === 'moons' || (mission === 'weak' ? weak.length > 0 : target && kinds.length > 0));
  const launch = () => {
    if (!canLaunch) return;
    launchProbe(mission === 'moons' ? { kind: 'moons', planetId }
      : mission === 'weak' ? { kind: 'weak', planetId, spots: weak.map(w => ({ kind: w.kind, id: w.id, reasons: w.reasons })) }
      : { kind: 'supplies', planetId, moonId: target, kinds });
    onClose();
  };
  const toggle = (kind: SupplyKind) => setKinds(list => (list.includes(kind) ? list.filter(k => k !== kind) : [...list, kind]));
  const card = (active: boolean) =>
    `flex-1 rounded-xl border p-4 text-left transition-colors ${active ? 'border-hologram-cyan/60 bg-white/[0.06]' : 'border-white/[0.1] hover:border-white/25'}`;

  return (
    <div className="fixed inset-0 z-[920] flex items-center justify-center bg-black/70 backdrop-blur-sm pointer-events-auto" onClick={onClose}>
      <div role="dialog" aria-label="탐사선 보내기" className="w-[min(94vw,52rem)] rounded-3xl border border-white/10 bg-[#070b16]/95 p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
        <p className="text-sm text-white/60">{planet.name} 관제소</p>
        <h2 className="mt-1 text-2xl text-white">탐사선 보내기</h2>

        <div className="mt-5 flex gap-3">
          <button onClick={() => setMission('moons')} className={card(mission === 'moons')}>
            <span className="block text-white">미개척 위성 탐사</span>
            <span className="mt-1 block text-sm leading-6 text-white/65">이 분야에서 아직 안 다룬 세부 주제를 찾아 새 위성 후보로 가져와요.</span>
          </button>
          <button onClick={() => setMission('supplies')} disabled={planet.moons.length === 0} className={`${card(mission === 'supplies')} disabled:opacity-40`}>
            <span className="block text-white">보급품 탐사</span>
            <span className="mt-1 block text-sm leading-6 text-white/65">위성 하나를 공부할 논문·영상·블로그·문서·GitHub 자료를 가져와요.</span>
          </button>
          <button onClick={() => setMission('weak')} className={card(mission === 'weak')}>
            <span className="block text-white">약점 탐사</span>
            <span className="mt-1 block text-sm leading-6 text-white/65">자주 틀린 기록과 용어를 메울 보강 메모, 확인 문제, 설명 자료를 가져와요.</span>
          </button>
        </div>

        {mission === 'weak' && (
          <div className="mt-5">
            {weak.length > 0 ? (
              <>
                <p className="text-sm text-white/70">이번에 살펴볼 약점 {weak.length}곳</p>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {weak.map(w => (
                    <li key={`${w.kind}:${w.id}`} className="flex items-baseline justify-between gap-3 rounded-lg border border-white/[0.08] px-3 py-2 text-sm">
                      <span className="truncate text-white">{w.title}<span className="ml-2 text-white/50">{w.kind === 'term' ? '용어' : '기록'}</span></span>
                      <span className="shrink-0 text-white/60">{w.reasons.join(' · ')}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="rounded-lg border border-dashed border-white/[0.12] px-4 py-4 text-sm text-white/70">이 행성에는 지금 약점이 없어요. 연습하다 틀리거나 복습이 밀리면 여기서 보강할 수 있어요.</p>
            )}
          </div>
        )}

        {mission === 'supplies' && (
          <div className="mt-5 flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-sm text-white/70">
              어느 위성으로?
              <select value={target} onChange={e => setTarget(e.target.value)} className="rounded-lg border border-white/[0.12] bg-black/30 px-3 py-2 text-white outline-none focus:border-white/30">
                {planet.moons.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            <div>
              <p className="text-sm text-white/70">무엇을 가져올까요?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {SUPPLY_KINDS.map(k => (
                  <button
                    key={k.kind}
                    onClick={() => toggle(k.kind)}
                    aria-pressed={kinds.includes(k.kind)}
                    className={`rounded-full border px-3.5 py-1.5 text-sm transition-colors ${kinds.includes(k.kind) ? 'border-hologram-cyan/60 bg-hologram-cyan/10 text-white' : 'border-white/15 text-white/60 hover:text-white'}`}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {busy && <p className="mt-5 text-sm text-white/70">탐사선이 아직 돌아오지 않았어요. 돌아온 뒤에 다시 보낼 수 있어요.</p>}
        <div className="mt-6 flex justify-end gap-3">
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-white/70 hover:text-white">취소</button>
          <button onClick={launch} disabled={!canLaunch} className="rounded-lg bg-hologram-cyan px-5 py-2 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-30">
            발사
          </button>
        </div>
      </div>
    </div>
  );
};
