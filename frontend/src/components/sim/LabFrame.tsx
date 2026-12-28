import { useState, type ReactNode } from 'react';
import type { LabGoal, LabInfo, LabState } from '../../utils/simLab';
import { EventList, GoalLine, GoalList, KeepNote } from './Goals';
import { quiet } from './lab';

/** The moon is missing when the lab was opened from the main screen. */
export interface LabScope { moonId?: string; recordId?: string }

/** The look all labs share: one scene, beside it what can be done now, one goal at a time below, and the rest in a drawer that leaves the scene in sight. */
export function LabFrame({ scope, sim, summary, goals, state, held, scene, side, news, speeds, speed, onSpeed, onFresh, details, about }: {
  scope: LabScope; sim: LabInfo; summary: string; goals: LabGoal[]; state: Pick<LabState, 'reached' | 'log'>; held?: (id: string) => string;
  scene: ReactNode; side: ReactNode; news: string;
  /** A second speed next to the normal one: how fast, and what the button says. */
  speeds?: [number, string]; speed: number; onSpeed: (speed: number) => void;
  /** A lab that can't start over can't be stopped either. */
  onFresh?: () => void;
  details?: ReactNode; about: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <main className="custom-scrollbar flex min-h-0 flex-1 overflow-y-auto px-10 py-5">
        {/* As wide as the window, unless the scene would then be taller than it. */}
        <div className="m-auto grid w-full max-w-[max(60rem,calc((100vh-13rem)*2.5))] grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-10">
          <section className="relative self-start">{scene}</section>
          <section>
            {side}
            <p className="mt-6 min-h-14 leading-7 text-white/90" aria-live="polite">{news}</p>
          </section>
        </div>
      </main>
      <footer className="flex items-center justify-between gap-6 border-t border-white/10 px-10 py-3 text-sm">
        <GoalLine goals={goals} reached={state.reached} held={held} />
        <div className="flex shrink-0 gap-1">
          {onFresh && <button onClick={() => onSpeed(speed === 0 ? 1 : 0)} aria-pressed={speed === 0} className={quiet}>{speed === 0 ? '계속하기' : '멈추기'}</button>}
          {speeds && <button onClick={() => onSpeed(speed === speeds[0] ? 1 : speeds[0])} aria-pressed={speed === speeds[0]} className={`${quiet} ${speed === speeds[0] ? '!text-hologram-cyan' : ''}`}>{speeds[1]}</button>}
          {onFresh && <button onClick={onFresh} className={quiet}>처음부터</button>}
          <button onClick={() => setOpen(o => !o)} aria-expanded={open} className={quiet}>{open ? '접기' : `자세히${state.reached.length ? ` · 해낸 일 ${state.reached.length}` : ''}`}</button>
        </div>
      </footer>
      {open && (
        <aside aria-label="자세히" className="custom-scrollbar absolute bottom-[3.75rem] right-0 top-0 w-[calc((100%-7.5rem)/3+3.75rem)] space-y-8 overflow-y-auto rounded-tl-2xl border-l border-t border-white/10 bg-panel px-8 py-7">
          <section>
            <GoalList goals={goals} reached={state.reached} />
            <KeepNote scope={scope} report={{ sim, summary, goals, reached: state.reached, log: state.log }} />
          </section>
          {details && <section>{details}</section>}
          <section><EventList log={state.log} /></section>
          <p className="text-xs leading-5 text-white/50">{about}</p>
        </aside>
      )}
    </div>
  );
}

/** A note low (or high) over a scene nothing has been done in yet. */
export const Invite = ({ children, high = false }: { children: ReactNode; high?: boolean }) => <p className={`pointer-events-none absolute inset-x-0 mx-auto w-fit rounded-xl bg-black/70 px-4 py-2 ${high ? 'top-4' : 'bottom-14'}`}>{children}</p>;
