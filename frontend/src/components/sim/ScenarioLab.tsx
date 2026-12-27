import { useState } from 'react';
import type { ScenarioMission, ScenarioSimulation } from '../../utils/simCatalog';
import { judgeCase } from '../../utils/simNote';
import { choiceStyle, type LabAnswer } from './lab';

/** One situation and what could be done about it. There is one try, as in the real thing.
 *  The condition is the note's own words, so it leads; the example scene is the AI's and can be off. */
export function ScenarioLab({ sim, mission, finished, onAnswer }: { sim: ScenarioSimulation; mission: ScenarioMission; finished: boolean; onAnswer: (answer: LabAnswer) => void }) {
  const [picked, setPicked] = useState<number | null>(null);

  return (
    <div>
      <div className="rounded-2xl border border-white/12 bg-white/[0.03] px-9 py-12">
        <p className="text-sm text-white/60">지금 상황</p>
        <p className="mt-4 text-2xl leading-10">{sim.cases[mission.case].when}…</p>
        <p className="mt-5 leading-7 text-white/70"><span className="text-white/50">예</span> {sim.cases[mission.case].scene}</p>
      </div>
      <div className="mt-6 grid gap-3">
        {mission.options.map(option => (
          <button key={option} disabled={finished} onClick={() => { setPicked(option); onAnswer({ ...judgeCase(sim.cases, mission.case, option), finished: true }); }}
            className={`text-left text-lg ${choiceStyle(finished, option === mission.case, option === picked)} px-6 py-4`}>{sim.cases[option].answer}</button>
        ))}
      </div>
    </div>
  );
}
