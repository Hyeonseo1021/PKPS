import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { SEEDED } from '../utils/achievements';
import { badgeStates, newlyEarned, type Badge, type BadgeContext, type BadgeGroup } from '../utils/badges';
import { calibrate } from '../utils/confidence';
import { moonGrowth } from '../utils/moonGrowth';

const readNumber = (key: string) => { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } };

/** Everything the medals look at, from the store and the small counters kept in this browser. */
function useBadgeContext(): BadgeContext | null {
  const profileId = useAppStore(s => s.profileId);
  const planets = useAppStore(s => s.planets);
  const records = useAppStore(s => s.knowledgeRecords);
  const terms = useAppStore(s => s.terms);
  const stats = useAppStore(s => s.studyStats);
  const graph = useAppStore(s => s.conceptGraph);
  const capsules = useAppStore(s => s.capsules);
  const achievements = useAppStore(s => s.achievements);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick(t => t + 1);
    window.addEventListener('pkps:progress', bump);
    window.addEventListener('focus', bump);
    return () => { window.removeEventListener('pkps:progress', bump); window.removeEventListener('focus', bump); };
  }, []);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(id); }, []);

  return useMemo(() => {
    void tick;
    if (!profileId || !stats || !graph || !achievements) return null;
    const cities = planets.flatMap(p => p.moons).filter(m => moonGrowth(records.filter(r => r.moonId === m.id), now).stage === 3).length;
    const planetsOf = new Map(graph.concepts.map(c => [c.id, new Set(c.planetIds)]));
    const crossLinks = graph.concepts.filter(c => c.planetIds.length >= 2).length + graph.links.filter(l => {
      const a = planetsOf.get(l.source), b = planetsOf.get(l.target);
      return a && b && a.size > 0 && b.size > 0 && ![...a].some(id => b.has(id));
    }).length;
    const calibration = calibrate(achievements.confidence);
    return {
      notes: records.filter(r => r.sourceType !== 'Memo').length,
      terms: terms.length, cities, streak: stats.streak,
      studyMinutes: Math.round(stats.days.reduce((s, d) => s + d.seconds, 0) / 60),
      concepts: graph.concepts.length, crossLinks,
      capsulesBuried: capsules.length, capsulesGrown: capsules.filter(c => c.rating === 'better').length,
      robotPoints: achievements.crewPoints, voyages: achievements.voyages,
      defenseBest: Math.max(0, ...planets.map(p => readNumber(`pkps-defense-best-${p.id}`))),
      dockings: achievements.dockings, alignments: achievements.alignments,
      calibratedRated: calibration?.rated ?? 0, calibratedBias: calibration?.bias ?? null,
    };
  }, [profileId, planets, records, terms, stats, graph, capsules, achievements, tick, now]);
}

const GROUP_HUE: Record<BadgeGroup, string> = { 기록: '#7dd3fc', 항해: '#fcd34d', 별자리: '#c4b5fd', 훈련: '#86efac' };

/** A medal: a ringed star, lit in its group's colour once earned. */
const Medal = ({ group, earned, size = 56 }: { group: BadgeGroup; earned: boolean; size?: number }) => {
  const hue = GROUP_HUE[group];
  return (
    <svg viewBox="0 0 56 56" width={size} height={size} aria-hidden="true">
      <circle cx="28" cy="28" r="25" fill={earned ? `${hue}22` : 'rgba(255,255,255,0.03)'} stroke={earned ? hue : 'rgba(255,255,255,0.18)'} strokeWidth="2" />
      <circle cx="28" cy="28" r="19" fill="none" stroke={earned ? hue : 'rgba(255,255,255,0.1)'} strokeOpacity="0.5" strokeDasharray="2 3" />
      <path d="M28 15 L31.5 24 L41 24.5 L33.5 30.5 L36 40 L28 34.5 L20 40 L22.5 30.5 L15 24.5 L24.5 24 Z" fill={earned ? hue : 'rgba(255,255,255,0.12)'} />
    </svg>
  );
};

/** The medal case, opened from the HUD. */
function Case({ ctx, earnedAt, onClose }: { ctx: BadgeContext; earnedAt: Record<string, string>; onClose: () => void }) {
  const states = badgeStates(ctx);
  const groups: BadgeGroup[] = ['기록', '항해', '별자리', '훈련'];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[740] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm" onClick={onClose}>
      <div className="custom-scrollbar max-h-[90vh] w-[min(60rem,96vw)] overflow-y-auto rounded-3xl border border-white/10 bg-[#070b16]/95 p-8 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-baseline justify-between">
          <div>
            <p className="text-sm tracking-widest text-hologram-cyan/80">항해 훈장</p>
            <h2 className="mt-1 text-3xl text-white">{states.filter(s => s.earned).length} / {states.length}</h2>
          </div>
          <button onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-white/65 hover:text-white">닫기</button>
        </div>
        {groups.map(group => (
          <section key={group} className="mt-7">
            <h3 className="text-sm text-white/55">{group}</h3>
            <ul className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
              {states.filter(s => s.badge.group === group).map(s => (
                <li key={s.badge.id} className={`flex items-center gap-3 rounded-2xl border p-3 ${s.earned ? 'border-white/15 bg-white/[0.04]' : 'border-white/[0.06]'}`}>
                  <Medal group={group} earned={s.earned} />
                  <div className="min-w-0 flex-1">
                    <p className={s.earned ? 'text-white' : 'text-white/55'}>{s.badge.name}</p>
                    <p className="text-xs leading-5 text-white/50">{s.badge.desc}</p>
                    {s.earned
                      ? earnedAt[s.badge.id] && <p className="text-xs text-white/35">{localDate(earnedAt[s.badge.id])}</p>
                      : (
                        <div className="mt-1.5 flex items-center gap-2">
                          <span className="h-1 flex-1 rounded-full bg-white/[0.08]"><span className="block h-full rounded-full" style={{ width: `${s.progress * 100}%`, background: GROUP_HUE[group] }} /></span>
                          <span className="text-xs tabular-nums text-white/45">{Math.min(s.value, s.badge.goal)}/{s.badge.goal}</span>
                        </div>
                      )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="mt-6 text-xs text-white/40">공부 시간은 최근 140일 기록으로 셈해요. 연속 항해·집중 항해·도킹 같은 몇몇 숫자는 이 컴퓨터에 저장돼요.</p>
      </div>
    </div>
  );
}

/** Watches for new medals (a short notice in the corner) and shows the case when asked. */
/** The day a badge was earned, as this computer's date (the stored time is UTC, a day behind before 9 a.m. in Korea). */
const localDate = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const BadgeLayer = () => {
  const profileId = useAppStore(s => s.profileId);
  const open = useAppStore(s => s.badgeCaseOpen);
  const setOpen = useAppStore(s => s.setBadgeCaseOpen);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  const hasStats = useAppStore(s => s.studyStats !== null);
  const ctx = useBadgeContext();
  const saved = useAppStore(s => s.achievements?.badges ?? null);
  const addBadges = useAppStore(s => s.addBadges);
  const sending = useRef('');
  const [toast, setToast] = useState<{ title: string; text: string } | null>(null);
  const hideTimer = useRef(0);

  useEffect(() => { if (profileId && !hasStats) void fetchStudyStats(); }, [profileId, hasStats, fetchStudyStats]);

  const show = useCallback((title: string, text: string) => {
    setToast({ title, text });
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setToast(null), 6000);
  }, []);

  // New medals are saved on the profile; each is announced once (the profile remembers the date).
  useEffect(() => {
    if (!ctx || !profileId || !saved) return;
    const nowIso = new Date().toISOString();
    const first = !saved[SEEDED];
    const { fresh, next } = newlyEarned(badgeStates(ctx), saved, nowIso);
    if (fresh.length === 0 && !first) return;
    const earned: Record<string, string> = Object.fromEntries(fresh.map(b => [b.id, next[b.id]]));
    if (first) earned[SEEDED] = nowIso;
    const signature = Object.keys(earned).sort().join(',');
    if (sending.current === signature) return;
    sending.current = signature;
    void addBadges(earned);
    window.setTimeout(() => {
      // The first time, medals already deserved are given quietly, with one line about them.
      if (first) { if (fresh.length) show('항해 훈장', `이미 훈장 ${fresh.length}개를 받았어요. 훈장 진열장에서 볼 수 있어요.`); }
      else if (fresh.length === 1) show('새 훈장', `${fresh[0].name} · ${fresh[0].desc}`);
      else show('새 훈장', fresh.map((b: Badge) => b.name).join(', '));
    }, 0);
  }, [ctx, profileId, saved, addBadges, show]);

  return createPortal(
    <>
      {toast && (
        <button
          onClick={() => { setToast(null); setOpen(true); }}
          className="fixed bottom-28 right-8 z-[750] flex items-center gap-3 rounded-2xl border border-amber-200/30 bg-[#0b0f1c]/95 px-5 py-4 text-left shadow-2xl backdrop-blur"
        >
          <Medal group="항해" earned size={40} />
          <span><span className="block text-sm text-amber-200">{toast.title}</span><span className="block text-white">{toast.text}</span></span>
        </button>
      )}
      {open && ctx && <Case ctx={ctx} earnedAt={saved ?? {}} onClose={() => setOpen(false)} />}
    </>,
    document.body,
  );
};
