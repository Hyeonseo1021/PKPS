import { useState } from 'react';
import type { FlowMission, FlowSimulation } from '../../utils/simCatalog';
import { judgeStep } from '../../utils/simNote';
import type { LabAnswer } from './lab';

/** A process built one step at a time. What each step does shows once it is in its place. */
export function FlowLab({ sim, mission, finished, onAnswer }: { sim: FlowSimulation; mission: FlowMission; finished: boolean; onAnswer: (answer: LabAnswer) => void }) {
  const [refused, setRefused] = useState<number | null>(null);
  const complete = finished && mission.step === sim.missions.length - 1;
  const done = complete ? sim.steps.length : mission.step + (finished ? 1 : 0);

  const pick = (step: number) => {
    const result = judgeStep(sim.steps, mission.step, step);
    if (!result.ok) {
      setRefused(step);
      window.setTimeout(() => setRefused(null), 380);
    }
    onAnswer({ ...result, finished: result.ok });
  };

  return (
    <div>
      <ol>
        {sim.steps.map((step, i) => {
          const placed = i < done;
          const now = i === mission.step && !finished;
          return (
            <li key={i} className="relative flex gap-5 pb-4 last:pb-0">
              {i < sim.steps.length - 1 && <span aria-hidden="true" className={`absolute bottom-0 left-[1.1875rem] top-10 w-0.5 ${i < done - 1 ? 'bg-hologram-cyan/70' : 'bg-white/12'}`} />}
              <span aria-hidden="true" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${placed ? 'border-hologram-cyan bg-hologram-cyan/20 text-hologram-cyan' : now ? 'border-hologram-cyan text-white' : 'border-white/20 text-white/45'}`}>{i + 1}</span>
              <div className={`min-h-16 flex-1 rounded-xl border px-5 py-3 ${placed ? 'border-hologram-cyan/40 bg-hologram-cyan/[0.07]' : now ? 'border-dashed border-hologram-cyan/70' : 'border-dashed border-white/15'}`}>
                {placed ? <><p className="text-lg text-hologram-cyan">{step.name}</p><p className="mt-0.5 leading-6 text-white/80">{step.what}</p></> : <p className="py-2 text-sm text-white/50">{now ? '여기에 올 단계를 고르세요' : '빈 단계'}</p>}
              </div>
            </li>
          );
        })}
      </ol>
      {!finished && (
        <div className="mt-6 flex flex-wrap gap-3">
          {sim.choices.filter(step => step >= done).map(step => (
            <button key={step} onClick={() => pick(step)} className={`rounded-xl border px-5 py-3 text-lg transition-colors ${refused === step ? 'defense-miss border-danger' : 'border-white/20 bg-white/[0.04] hover:border-hologram-cyan/70'}`}>{sim.steps[step].name}</button>
          ))}
        </div>
      )}
      {complete && <p className="mt-5 text-sm text-white/60">하나 남은 ‘{sim.steps[sim.steps.length - 1].name}’ 단계도 마지막에 놓았어요.</p>}
    </div>
  );
}
