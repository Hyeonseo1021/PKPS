import { useState } from 'react';
import type { ExploreMission } from '../../utils/simCatalog';
import { judgeCurrent, judgePower, measure, milliamps, ohmText, OHMS, VOLTS, wattText, type Circuit } from '../../utils/simCircuit';
import type { LabAnswer } from './lab';

/** The wire's moving dots: one pass is shorter the more current flows. */
const Flow = ({ d, amps }: { d: string; amps: number }) =>
  amps > 0 ? <path d={d} fill="none" stroke="rgb(var(--accent-rgb))" strokeWidth="5" className="sim-current" style={{ animationDuration: `${Math.min(6, Math.max(0.15, 0.024 / amps))}s` }} /> : null;

const Resistor = ({ x, y, label }: { x: number; y: number; label: string }) => (
  <g>
    <rect x={x - 48} y={y - 16} width="96" height="32" rx="6" fill="#0b0f1a" stroke="rgba(255,255,255,0.7)" strokeWidth="2" />
    <path d={`M${x - 40} ${y} l8 -9 l12 18 l12 -18 l12 18 l12 -18 l12 18 l12 -9`} fill="none" stroke="var(--warning)" strokeWidth="2.5" />
    <text x={x} y={y - 26} textAnchor="middle" fill="white" fontSize="17">{label}</text>
  </g>
);

function Diagram({ circuit, shown }: { circuit: Circuit; shown: boolean }) {
  const { amps } = measure(circuit);
  const { second } = circuit;
  const parallel = second?.join === 'parallel';
  const loop = 'M80 200 V80 H560 V320 H80 V200';
  const branch = 'M200 80 V165 H440 V80';
  const text = shown
    ? `전압 ${circuit.volts}볼트, 저항 ${circuit.ohms}옴${second ? `과 ${second.ohms}옴 ${parallel ? '병렬' : '직렬'}` : ''}, 전체 전류 ${milliamps(amps)}`
    : `전압 ${circuit.volts}볼트, 저항 ${circuit.ohms}옴, 전류는 아직 측정 전`;
  return (
    <svg viewBox="0 0 640 390" className="w-full" role="img" aria-label={text}>
      <path d={loop} fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="3" />
      {parallel && <path d={branch} fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="3" />}
      {shown && <Flow d={loop} amps={amps} />}
      {shown && parallel && <Flow d={branch} amps={circuit.volts / second.ohms} />}

      {/* battery */}
      <rect x="55" y="182" width="50" height="36" fill="#05070f" />
      <path d="M52 186 H108" stroke="white" strokeWidth="3" />
      <path d="M66 214 H94" stroke="white" strokeWidth="7" />
      <text x="118" y="188" fill="white" fillOpacity="0.7" fontSize="17">+</text>
      <text x="118" y="222" fill="white" fillOpacity="0.7" fontSize="17">−</text>
      <text x="142" y="206" fill="white" fontSize="20">{circuit.volts} V</text>

      {second?.join === 'series'
        ? <><Resistor x={210} y={80} label={ohmText(circuit.ohms)} /><Resistor x={430} y={80} label={ohmText(second.ohms)} /></>
        : <Resistor x={320} y={80} label={ohmText(circuit.ohms)} />}
      {parallel && <Resistor x={320} y={165} label={ohmText(second.ohms)} />}

      {/* ammeter */}
      <circle cx="320" cy="320" r="30" fill="#0b0f1a" stroke="rgb(var(--accent-rgb))" strokeWidth="2" />
      <text x="320" y="328" textAnchor="middle" fill="white" fontSize="22">A</text>
      <text x="320" y="376" textAnchor="middle" fill="white" fontSize="20">{shown ? milliamps(amps) : '?'}</text>
    </svg>
  );
}

const Knob = ({ label, value, text, range, onChange }: { label: string; value: number; text: string; range: { min: number; max: number; step: number }; onChange: (v: number) => void }) => (
  <label className="block flex-1">
    <span className="flex justify-between text-sm text-white/70"><span>{label}</span><span className="tabular-nums text-white">{text}</span></span>
    <input type="range" {...range} value={value} onChange={e => onChange(Number(e.target.value))} aria-valuetext={text}
      className="slider-thumb-cyan mt-3 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/20" />
  </label>
);

/** One circuit mission. Readings stay hidden until the learner has measured or guessed. */
export function CircuitLab({ mission, finished, onAnswer }: { mission: ExploreMission; finished: boolean; onAnswer: (answer: LabAnswer) => void }) {
  const [circuit, setCircuit] = useState(mission.start);
  const [measured, setMeasured] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const shown = finished || measured || mission.kind === 'predict';
  const { watts, totalOhms } = measure(circuit);

  const change = (part: Partial<Circuit>) => { setCircuit(c => ({ ...c, ...part })); setMeasured(false); };
  const check = () => {
    if (mission.kind !== 'adjust') return;
    const result = 'amps' in mission.target ? judgeCurrent(circuit, mission.target.amps) : judgePower(circuit, mission.target.maxWatts);
    setMeasured(true);
    onAnswer({ ...result, finished: result.ok });
  };
  const guess = (option: number) => {
    if (mission.kind !== 'predict' || finished) return;
    const ok = option === mission.answer;
    setPicked(option);
    setCircuit(mission.after);
    onAnswer({ ok, message: `${ok ? '예상이 맞았어요. ' : '예상과 달라요. '}${mission.explain}`, finished: true });
  };

  return (
    <div>
      <div className="rounded-2xl border border-white/10 bg-[#05070f] p-5">
        <Diagram circuit={circuit} shown={shown} />
        <dl className="mt-3 grid grid-cols-2 gap-3 text-center">
          {[['합성 저항', ohmText(totalOhms)], ['소비 전력', wattText(watts)]].map(([name, value]) => (
            <div key={name} className="rounded-xl bg-white/[0.04] py-2"><dt className="text-xs text-white/60">{name}</dt><dd className="text-lg tabular-nums">{shown ? value : '?'}</dd></div>
          ))}
        </dl>
      </div>

      {mission.kind === 'predict' && (
        <div className="mt-5 grid grid-cols-3 gap-3">
          {mission.options.map((option, i) => (
            <button key={option} onClick={() => guess(i)} disabled={finished}
              className={`rounded-xl border px-3 py-3 transition-colors ${finished && i === mission.answer ? 'border-success/70 bg-success/10' : picked === i ? 'border-danger/60 bg-danger/10' : 'border-white/15 bg-white/[0.04] enabled:hover:border-hologram-cyan/60 disabled:opacity-50'}`}>
              {option}
            </button>
          ))}
        </div>
      )}

      {(mission.kind === 'adjust' || finished) && (
        <div className="mt-5 flex items-end gap-8">
          {finished && <Knob label="전압" value={circuit.volts} text={`${circuit.volts} V`} range={VOLTS} onChange={volts => change({ volts })} />}
          <Knob label={circuit.second ? '첫째 저항' : '저항'} value={circuit.ohms} text={ohmText(circuit.ohms)} range={OHMS} onChange={ohms => change({ ohms })} />
          {!finished && <button onClick={check} className="rounded-xl bg-hologram-cyan px-6 py-2.5 text-black hover:bg-white">측정하기</button>}
        </div>
      )}
      {finished && <p className="mt-3 text-sm text-white/60">값을 바꿔 보며 더 살펴봐도 돼요. 점수에는 영향이 없어요.</p>}
    </div>
  );
}
