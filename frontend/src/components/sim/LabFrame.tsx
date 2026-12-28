import { useState, type ReactNode } from 'react';
import type { LabGoal, LabInfo, LabState } from '../../utils/simLab';
import { EventList, GoalLine, GoalList, KeepNote } from './Goals';
import { quiet } from './lab';

/** The moon is missing when the lab was opened from the main screen. */
export interface LabScope { moonId?: string; recordId?: string }

/** The look all labs share: one scene, beside it what can be done now, one goal at a time, and the rest on demand. */
export function LabFrame({ scope, sim, summary, goals, state, held, scene, side, news, speeds, speed, onSpeed, onFresh, details, about }: {
  scope: LabScope; sim: LabInfo; summary: string; goals: LabGoal[]; state: LabState; held?: (id: string) => string;
  scene: ReactNode; side: ReactNode; news: string;
  /** A second speed next to the normal one: how fast, and what the button says. */
  speeds: [number, string]; speed: number; onSpeed: (speed: number) => void; onFresh: () => void;
  details?: ReactNode; about: string;
}) {
  const [open, setOpen] = useState(false);
  const [other, name] = speeds;
  return (
    <main className="custom-scrollbar w-full flex-1 overflow-y-auto px-10 pb-8 pt-5">
      <div className="mx-auto max-w-[76rem]">
        <div className="grid grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-8">
          <section className="relative self-start">{scene}</section>
          <section>
            {side}
            <p className="mt-5 min-h-14 leading-7 text-white/85" aria-live="polite">{news}</p>
          </section>
        </div>
        <div className="mt-5 flex items-center justify-between gap-6 text-sm">
          <GoalLine goals={goals} reached={state.reached} held={held} />
          <div className="flex shrink-0 gap-1">
            <button onClick={() => onSpeed(speed === 0 ? 1 : 0)} aria-pressed={speed === 0} className={quiet}>{speed === 0 ? '계속하기' : '멈추기'}</button>
            <button onClick={() => onSpeed(speed === other ? 1 : other)} aria-pressed={speed === other} className={`${quiet} ${speed === other ? '!text-hologram-cyan' : ''}`}>{name}</button>
            <button onClick={onFresh} className={quiet}>처음부터</button>
            <button onClick={() => setOpen(o => !o)} aria-expanded={open} className={quiet}>{open ? '접기' : `자세히${state.reached.length ? ` · 해낸 일 ${state.reached.length}` : ''}`}</button>
          </div>
        </div>
        {open && (
          <div className="mt-8 grid grid-cols-2 gap-10 border-t border-white/10 pt-6">
            <section>{details}<EventList log={state.log} /></section>
            <section>
              <GoalList goals={goals} reached={state.reached} />
              <KeepNote scope={scope} report={{ sim, summary, goals, reached: state.reached, log: state.log }} />
              <p className="mt-5 text-xs leading-5 text-white/45">{about}</p>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}

/** A note over the middle of a scene nothing has been done in yet. */
export const Invite = ({ children }: { children: ReactNode }) => <p className="pointer-events-none absolute inset-0 m-auto h-fit w-fit rounded-xl bg-black/65 px-5 py-3">{children}</p>;
