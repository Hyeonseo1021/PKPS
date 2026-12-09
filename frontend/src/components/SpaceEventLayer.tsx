import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { eventsEnabled, loadMemory, markShown, nextEvent, saveMemory, type SpaceEventKind } from '../utils/spaceEvents';
import { formatClock } from '../utils/talk';

const ROLL_EVERY = 30_000;
const FIRST_ROLL_AFTER = 20_000;
const LABEL: Record<SpaceEventKind, string> = { comet: '돌발 퀴즈', blackhole: '잊혀가는 기록', eclipse: '행성 집중', meteor: '틀린 문제 다시' };
const ACTION: Record<SpaceEventKind, string> = { comet: '혜성 잡기', blackhole: '기록 꺼내기', eclipse: '집중 연습', meteor: '유성우 맞기' };

/**
 * Starts space events while the main screen is open and shows the current one as a card.
 * Rules live in utils/spaceEvents; this only keeps time and remembers what was shown.
 */
export const SpaceEventLayer = ({ hidden }: { hidden: boolean }) => {
  const activeEvent = useAppStore(s => s.activeEvent);
  const setActiveEvent = useAppStore(s => s.setActiveEvent);
  const acceptEvent = useAppStore(s => s.acceptEvent);
  const [now, setNow] = useState(Date.now);
  const lastRoll = useRef(0);

  useEffect(() => {
    lastRoll.current = Date.now() - ROLL_EVERY + FIRST_ROLL_AFTER;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      const state = useAppStore.getState();
      const event = state.activeEvent;
      if (event?.expiresAt && t > event.expiresAt) {
        state.setActiveEvent(null);
        return;
      }
      const busy = state.selectedPlanetId || state.selectedMoonId || state.alienEncounterPlanetId || state.alienEncounterMoonId
        || state.practiceScope || state.talkScope || state.isDiaryOpen || state.isSearchOpen;
      if (event || busy || !state.profileId || t - lastRoll.current < ROLL_EVERY || !eventsEnabled()) return;
      lastRoll.current = t;
      const memory = loadMemory(state.profileId, t);
      const next = nextEvent({ records: state.knowledgeRecords, terms: state.terms, planets: state.planets, memory, now: t, rand: Math.random });
      if (next) {
        saveMemory(state.profileId, markShown(memory, next.kind, t));
        state.setActiveEvent(next);
      }
    };
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (!activeEvent || hidden) return null;
  const left = activeEvent.expiresAt ? Math.max(0, (activeEvent.expiresAt - now) / 1000) : null;

  return (
    <section
      aria-live="polite"
      aria-label={activeEvent.title}
      className="space-event-card absolute bottom-8 left-6 z-[60] w-[24rem] rounded-2xl border border-white/10 bg-panel/85 p-6 backdrop-blur-xl pointer-events-auto"
    >
      <div className="flex items-baseline justify-between">
        <p className="text-sm text-white/45">{LABEL[activeEvent.kind]}</p>
        {left !== null && <p className={`text-sm tabular-nums ${left < 20 ? 'text-warning' : 'text-white/45'}`}>{formatClock(left)} 남음</p>}
      </div>
      <h2 className="note-serif mt-2 text-2xl text-white">{activeEvent.title}</h2>
      <p className="mt-3 leading-7 text-white/70">{activeEvent.description}</p>
      <div className="mt-5 flex gap-2">
        <button onClick={acceptEvent} className="flex-1 rounded-xl bg-hologram-cyan py-3 font-medium text-black transition-colors hover:bg-white">{ACTION[activeEvent.kind]}</button>
        <button onClick={() => setActiveEvent(null)} className="rounded-xl border border-white/15 px-5 py-3 text-white/60 transition-colors hover:bg-white/[0.06] hover:text-white">다음에</button>
      </div>
    </section>
  );
};
