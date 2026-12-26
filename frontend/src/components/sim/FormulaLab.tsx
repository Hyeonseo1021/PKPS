import { useState } from 'react';
import { CHANGES, evaluate, judgeTarget, withUnit, type Formula, type FormulaMission, type Values } from '../../utils/simFormula';
import { Knob } from './Knob';
import { choiceStyle, type LabAnswer } from './lab';

const BOX = { left: 90, right: 610, top: 40, bottom: 290 };

/** How the output changes with one input, and where the experiment is on that curve. */
function Curve({ formula, knob, values, before, target, shown }: { formula: Formula; knob: string; values: Values; before: Values | null; target?: number; shown: boolean }) {
  const input = formula.inputs.find(i => i.key === knob)!;
  const at = (x: number, base = values) => evaluate(formula, { ...base, [knob]: x });
  // An inverse curve shoots up near zero: show it from a quarter of the smallest value of interest.
  const from = input.power === -1 ? Math.max(input.min, Math.min(input.start, values[knob], before?.[knob] ?? input.start) / 2) : 0;
  const top = 1.1 * Math.max(at(from), at(input.max), target ?? 0);
  const px = (x: number) => BOX.left + ((x - from) / (input.max - from)) * (BOX.right - BOX.left);
  const py = (y: number) => BOX.bottom - (y / top) * (BOX.bottom - BOX.top);
  const path = Array.from({ length: 61 }, (_, i) => from + (i / 60) * (input.max - from)).map((x, i) => `${i ? 'L' : 'M'}${px(x).toFixed(1)} ${py(at(x)).toFixed(1)}`).join(' ');
  const { name, unit } = formula.output;
  const now = { x: values[knob], y: at(values[knob]) };
  const label = shown ? `${name} ${withUnit(now.y, unit)}` : '?';
  // The value sits on the empty side of the curve: up and left of a rising one, up and right of a falling one.
  const falling = input.power === -1;
  const leftSide = px(now.x) > (falling ? 500 : BOX.left + 110);
  const lift = falling === leftSide ? 34 : 14;
  return (
    <svg viewBox="0 0 640 350" className="w-full" role="img" aria-label={`${input.name} ${withUnit(now.x, input.unit)}일 때 ${shown ? label : `${name}은 아직 확인 전`}`}>
      <path d={`M${BOX.left} ${BOX.top} V${BOX.bottom} H${BOX.right}`} fill="none" stroke="rgba(255,255,255,0.25)" />
      <text x={BOX.left} y={BOX.top - 14} fill="white" fillOpacity="0.7" fontSize="16">{name}{unit && ` (${unit})`}</text>
      <text x={BOX.right} y={BOX.bottom + 46} textAnchor="end" fill="white" fillOpacity="0.7" fontSize="16">{input.name}{input.unit && ` (${input.unit})`}</text>
      <text x={BOX.left} y={BOX.bottom + 22} textAnchor="middle" fill="white" fillOpacity="0.6" fontSize="14">{Number(from.toPrecision(3))}</text>
      <text x={BOX.right} y={BOX.bottom + 22} textAnchor="middle" fill="white" fillOpacity="0.6" fontSize="14">{input.max}</text>
      {target !== undefined && (
        <g>
          <path d={`M${BOX.left} ${py(target)} H${BOX.right}`} stroke="var(--warning)" strokeWidth="1.5" strokeDasharray="6 6" />
          <text x={BOX.left - 8} y={py(target) + 5} textAnchor="end" fill="white" fillOpacity="0.85" fontSize="14">목표</text>
        </g>
      )}
      <path d={`M${px(now.x)} ${BOX.bottom} V${shown ? py(now.y) : BOX.top}`} stroke="rgba(255,255,255,0.3)" strokeDasharray="3 5" />
      {shown ? (
        <>
          <path d={path} fill="none" stroke="rgb(var(--accent-rgb))" strokeWidth="2.5" strokeLinejoin="round" />
          {before && <circle cx={px(before[knob])} cy={py(at(before[knob], before))} r="6" fill="#05070f" stroke="white" strokeOpacity="0.7" strokeWidth="2" />}
          <circle cx={px(now.x)} cy={py(now.y)} r="8" fill="rgb(var(--accent-rgb))" stroke="#05070f" strokeWidth="2" />
          <text x={px(now.x) + (leftSide ? -14 : 14)} y={Math.max(BOX.top + 6, py(now.y) - lift)} textAnchor={leftSide ? 'end' : 'start'} fill="white" fontSize="19" stroke="#05070f" strokeWidth="5" paintOrder="stroke">{withUnit(now.y, unit)}</text>
        </>
      ) : <text x={(BOX.left + BOX.right) / 2} y="170" textAnchor="middle" fill="white" fillOpacity="0.6" fontSize="40">?</text>}
    </svg>
  );
}

/** One mission on a formula. The curve stays hidden until the learner has guessed or checked. */
export function FormulaLab({ formula, mission, finished, onAnswer }: { formula: Formula; mission: FormulaMission; finished: boolean; onAnswer: (answer: LabAnswer) => void }) {
  const [values, setValues] = useState(mission.start);
  const [checked, setChecked] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [knob, setKnob] = useState(mission.knob);
  const shown = finished || checked;
  const open = formula.inputs.filter(i => finished || (mission.kind === 'adjust' && i.key === mission.knob));

  const change = (key: string, value: number) => { setValues(v => ({ ...v, [key]: value })); setChecked(false); setKnob(key); };
  const check = () => {
    if (mission.kind !== 'adjust') return;
    const result = judgeTarget(formula, values, mission.knob, mission.target);
    setChecked(true);
    onAnswer({ ...result, finished: result.ok });
  };
  const guess = (option: number) => {
    if (mission.kind !== 'predict' || finished) return;
    const ok = option === mission.answer;
    setPicked(option);
    setValues(mission.after);
    onAnswer({ ok, message: `${ok ? '예상이 맞았어요. ' : '예상과 달라요. '}${mission.explain}`, finished: true });
  };
  // The starting point stays on the curve while only the mission's input has moved.
  const before = mission.kind === 'predict' && finished && knob === mission.knob
    && formula.inputs.every(i => i.key === knob || values[i.key] === mission.start[i.key]) ? mission.start : null;

  return (
    <div>
      <div className="rounded-2xl border border-white/10 bg-[#05070f] p-5">
        <p className="text-center text-lg text-white/85">{formula.expression}</p>
        <Curve formula={formula} knob={knob} values={values} before={before} target={mission.kind === 'adjust' ? mission.target : undefined} shown={shown} />
        <dl className="mt-2 flex gap-3 text-center">
          {formula.inputs.map(i => (
            <div key={i.key} className="flex-1 rounded-xl bg-white/[0.04] py-2"><dt className="text-xs text-white/60">{i.name}</dt><dd className="text-lg tabular-nums">{withUnit(values[i.key], i.unit)}</dd></div>
          ))}
        </dl>
      </div>
      {mission.kind === 'predict' && (
        <div className="mt-5 grid grid-cols-3 gap-3">
          {CHANGES.map((option, i) => <button key={option} onClick={() => guess(i)} disabled={finished} className={choiceStyle(finished, i === mission.answer, picked === i)}>{option}</button>)}
        </div>
      )}
      {open.length > 0 && (
        <div className="mt-5 flex items-end gap-8">
          {open.map(i => <Knob key={i.key} label={i.name} value={values[i.key]} text={withUnit(values[i.key], i.unit)} range={i} onChange={v => change(i.key, v)} />)}
          {!finished && <button onClick={check} className="rounded-xl bg-hologram-cyan px-6 py-2.5 text-black hover:bg-white">확인하기</button>}
        </div>
      )}
      {finished && <p className="mt-3 text-sm text-white/60">값을 바꿔 보며 더 살펴봐도 돼요. 점수에는 영향이 없어요.</p>}
    </div>
  );
}
