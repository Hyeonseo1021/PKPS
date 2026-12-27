import { useState, type DragEvent } from 'react';
import type { PlaceMission, PlaceSimulation } from '../../utils/simCatalog';
import { judgePlace } from '../../utils/simNote';
import type { LabAnswer } from './lab';

/** Parts of what the note describes, each to be put in the place that matches what it does. */
export function PlaceLab({ sim, mission, finished, onAnswer }: { sim: PlaceSimulation; mission: PlaceMission; finished: boolean; onAnswer: (answer: LabAnswer) => void }) {
  const [placed, setPlaced] = useState<number[]>([]);
  const [over, setOver] = useState<number | null>(null);
  const [refused, setRefused] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const last = mission.part === sim.missions.length - 1;

  const drop = (place: number) => {
    setOver(null);
    if (finished || placed.includes(place)) return;
    const result = judgePlace(sim.parts, mission.part, place);
    if (!result.ok) {
      setRefused(place);
      window.setTimeout(() => setRefused(null), 380);
      onAnswer({ ...result, finished: false });
      return;
    }
    // The last empty place has only one part left for it.
    setPlaced(p => (last ? sim.parts.map((_, i) => i) : [...p, place]));
    onAnswer({ ...result, finished: true });
  };

  return (
    <div>
      <ul className="grid grid-cols-2 gap-4">
        {sim.places.map(place => {
          const filled = placed.includes(place);
          const part = sim.parts[place];
          return (
            <li key={place}>
              <button onClick={() => drop(place)} disabled={finished || filled}
                onDragOver={(e: DragEvent) => { if (!filled) { e.preventDefault(); setOver(place); } }} onDragLeave={() => setOver(null)}
                onDrop={(e: DragEvent) => { e.preventDefault(); drop(place); }}
                className={`flex h-full min-h-32 w-full flex-col justify-between gap-3 rounded-2xl border p-5 text-left transition-colors ${filled ? 'border-hologram-cyan/50 bg-hologram-cyan/[0.08]' : refused === place ? 'defense-miss border-danger' : over === place ? 'border-hologram-cyan bg-hologram-cyan/20' : 'border-dashed border-white/30 bg-white/[0.02] enabled:hover:border-hologram-cyan/70'}`}>
                <span className="leading-7 text-white/90">{part.place}</span>
                <span className={filled ? 'text-xl text-hologram-cyan' : 'text-sm text-white/45'}>{filled ? part.name : '빈 자리'}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {!finished && (
        <div className="mt-6 flex items-center gap-5">
          <span draggable onDragStart={e => { e.dataTransfer.setData('text/plain', mission.title); e.dataTransfer.effectAllowed = 'move'; setDragging(true); }}
            onDragEnd={() => { setDragging(false); setOver(null); }}
            className={`cursor-grab rounded-xl border border-hologram-cyan bg-hologram-cyan/15 px-6 py-3 text-xl ${dragging ? 'opacity-50' : ''}`}>{mission.title}</span>
          <span className="text-sm text-white/60">끌어다 놓거나, 알맞은 자리를 누르세요.</span>
        </div>
      )}
      {finished && last && <p className="mt-5 text-sm text-white/60">하나 남은 ‘{sim.parts[sim.parts.length - 1].name}’도 제자리에 놓았어요.</p>}
    </div>
  );
}
