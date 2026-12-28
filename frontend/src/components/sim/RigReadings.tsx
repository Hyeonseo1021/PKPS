import { CPU_LIMIT, MEMORY, PSU_MARGIN, PSUS, type Rig, type RigState } from '../../utils/simRig';

const Bar = ({ label, text, share, mark, hot }: { label: string; text: string; share: number; mark?: number; hot?: boolean }) => (
  <div>
    <p className="flex justify-between text-sm"><span className="text-white/70">{label}</span><span className={`tabular-nums ${hot ? 'text-warning' : ''}`}>{text}</span></p>
    <div className="relative mt-1 h-1.5 rounded-full bg-white/12">
      <span className={`absolute inset-y-0 left-0 rounded-full ${hot ? 'bg-warning' : 'bg-hologram-cyan'}`} style={{ width: `${Math.min(100, share * 100)}%` }} />
      {mark !== undefined && <span className="absolute -bottom-0.5 -top-0.5 w-0.5 bg-white/80" style={{ left: `${Math.min(99.5, mark * 100)}%` }} />}
    </div>
  </div>
);

const BOX = { left: 26, right: 268, top: 8, bottom: 116 };
const SPAN = 90;

/** The last minute and a half of both temperatures. */
function TempGraph({ state }: { state: RigState }) {
  const y = (t: number) => BOX.bottom - ((Math.min(115, t) - 15) / 100) * (BOX.bottom - BOX.top);
  const x = (at: number) => BOX.right - ((state.time - at) / SPAN) * (BOX.right - BOX.left);
  const line = (key: 'cpu' | 'gpu') => state.history.map((p, i) => `${i ? 'L' : 'M'}${Math.max(BOX.left, x(p.at)).toFixed(1)} ${y(p[key]).toFixed(1)}`).join(' ');
  // Keep the two names apart when the lines meet.
  const cpuAbove = state.cpuTemp >= state.gpuTemp;
  const gap = Math.max(0, 12 - Math.abs(y(state.cpuTemp) - y(state.gpuTemp))) / 2;
  return (
    <svg viewBox="0 0 310 136" className="w-full" role="img" aria-label={`온도 그래프. CPU ${Math.round(state.cpuTemp)}도, 그래픽 ${Math.round(state.gpuTemp)}도`}>
      {[35, 65, 95].map(t => <g key={t}><path d={`M${BOX.left} ${y(t)} H${BOX.right}`} stroke={t === CPU_LIMIT ? 'var(--danger)' : 'rgba(255,255,255,0.12)'} strokeDasharray={t === CPU_LIMIT ? '4 4' : undefined} /><text x={BOX.left - 5} y={y(t) + 4} textAnchor="end" fontSize="10" fill="rgba(255,255,255,0.6)">{t}</text></g>)}
      <path d={line('gpu')} fill="none" stroke="var(--accent-2)" strokeWidth="2" />
      <path d={line('cpu')} fill="none" stroke="var(--accent)" strokeWidth="2" />
      <text x={BOX.right + 5} y={y(state.cpuTemp) + 4 + (cpuAbove ? -gap : gap)} fontSize="11" fill="white">CPU</text>
      <text x={BOX.right + 5} y={y(state.gpuTemp) + 4 + (cpuAbove ? gap : -gap)} fontSize="11" fill="rgba(255,255,255,0.75)">그래픽</text>
      <text x={BOX.left} y="132" fontSize="10" fill="rgba(255,255,255,0.6)">90초 전</text><text x={BOX.right} y="132" textAnchor="end" fontSize="10" fill="rgba(255,255,255,0.6)">지금 (°C)</text>
    </svg>
  );
}

export function RigReadings({ rig, state }: { rig: Rig; state: RigState }) {
  const psu = PSUS[rig.psu].watts, gb = MEMORY[rig.memory].gb;
  // The bar's end is where the supply gives up, a little past its label.
  const most = psu * PSU_MARGIN;
  return (
    <div className="space-y-3">
      <Bar label="CPU 사용률" text={`${Math.round(state.cpuLoad * 100)}%`} share={state.cpuLoad} />
      <Bar label="CPU 속도" text={state.cpuClock < 0.995 ? `${Math.round(state.cpuClock * 100)}% (낮추는 중)` : '최고 속도'} share={state.cpuClock} hot={state.cpuClock < 0.995} />
      <Bar label="그래픽 사용률" text={`${Math.round(state.gpuLoad * 100)}%`} share={state.gpuLoad} />
      <Bar label="메모리" text={`${state.memoryGb} / ${gb} GB`} share={state.memoryGb / gb} hot={state.memoryGb > gb} />
      <Bar label="전력 (흰 선은 순간 최대)" text={`${Math.round(state.watts)} / ${psu} W`} share={state.watts / most} mark={state.power === 'off' ? undefined : state.peak / most} hot={state.peak > psu} />
      <TempGraph state={state} />
    </div>
  );
}
