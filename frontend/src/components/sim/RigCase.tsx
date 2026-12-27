import { COOLERS, CPUS, DISKS, GPUS, MEMORY, PSUS, type Controls, type Removable, type Rig, type RigState } from '../../utils/simRig';

export type RigPart = 'cpu' | 'cooler' | 'memory' | 'gpu' | 'disk' | 'psu' | 'caseFans';

const STOPS: [number, number[]][] = [[25, [70, 96, 150]], [55, [128, 148, 176]], [75, [232, 168, 96]], [95, [240, 84, 72]]];
/** Cool blue through amber to red. The number is always printed as well. */
function heat(temp: number): string {
  const i = Math.max(1, STOPS.findIndex(([t]) => temp <= t));
  const [[t0, a], [t1, b]] = temp >= 95 ? [STOPS[2], STOPS[3]] : [STOPS[i - 1], STOPS[i]];
  const k = Math.min(1, Math.max(0, (temp - t0) / (t1 - t0)));
  return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * k)).join(' ')})`;
}

const Fan = ({ x, y, r, speed }: { x: number; y: number; r: number; speed: number }) => (
  <g>
    <circle cx={x} cy={y} r={r} fill="#0b0d12" stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" />
    <g className={speed > 0 ? 'rig-fan' : undefined} style={{ animationDuration: `${speed > 0 ? (0.35 / speed).toFixed(2) : 0}s` }}>
      <circle cx={x} cy={y} r={r - 2} fill="transparent" />
      {[0, 72, 144, 216, 288].map(a => <path key={a} transform={`rotate(${a} ${x} ${y})`} d={`M${x} ${y} Q${x + r * 0.55} ${y - r * 0.75} ${x + r * 0.1} ${y - r * 0.86} Q${x - r * 0.3} ${y - r * 0.5} ${x} ${y}`} fill="rgba(255,255,255,0.32)" />)}
    </g>
    <circle cx={x} cy={y} r={r * 0.2} fill="#2a2f3a" />
  </g>
);

/** Inside the case: what each part is, how hot it is, and what is moving. Click a part to change it. */
export function RigCase({ rig, controls, state, onPick }: { rig: Rig; controls: Controls; state: RigState; onPick: (part: RigPart) => void }) {
  const live = state.power !== 'off';
  const turning = live ? Math.max(0.15, controls.fan / 100) : 0;
  const cpuFan = controls.cpuFanStuck ? 0 : turning;
  const cpuColor = heat(state.cpuTemp), gpuColor = heat(state.gpuTemp);
  const reading = state.power === 'on' && state.os.loads.length > 0;
  const sticks = MEMORY[rig.memory].sticks;
  const part = (id: RigPart, label: string) => ({
    role: 'button', tabIndex: 0, 'aria-label': label, className: 'cursor-pointer outline-none [&:hover>.edge]:stroke-white [&:focus-visible>.edge]:stroke-white',
    onClick: () => onPick(id), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(id); } },
  });
  const out = (id: Removable) => rig.out.includes(id);
  const text = { fill: 'white', fontSize: 13 };
  const small = { fill: 'rgba(255,255,255,0.65)', fontSize: 11 };

  return (
    <svg viewBox="0 0 640 372" className="w-full rounded-2xl border border-white/12 bg-[#05070f]">
      <rect width="640" height="372" fill={heat(state.caseTemp)} opacity={live ? 0.1 : 0.04} />
      <text x="16" y="24" {...small}>케이스 안 공기 {Math.round(state.caseTemp)}°C</text>

      {/* Air in at the front (right), out at the back (left). */}
      {live && rig.caseFans > 0 && [74, 150, 262].map(y => <path key={y} className="rig-air" style={{ animationDuration: `${(1.6 / (turning * rig.caseFans)).toFixed(2)}s` }} d={`M560 ${y} H86`} fill="none" stroke={heat(state.caseTemp)} strokeOpacity="0.55" strokeWidth="2" />)}
      <g {...part('caseFans', '케이스 팬')}>
        <rect className="edge" x="576" y="34" width="54" height="230" rx="10" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.15)" />
        {[0, 1, 2].map(i => (rig.caseFans > i ? <Fan key={i} x={603} y={74 + i * 75} r={22} speed={turning} /> : <circle key={i} cx={603} cy={74 + i * 75} r={22} fill="none" stroke="rgba(255,255,255,0.25)" strokeDasharray="4 5" />))}
      </g>

      <rect x="128" y="38" width="318" height="232" rx="8" fill="#0f1a1a" stroke="rgba(255,255,255,0.18)" />
      <path className={live ? 'sim-current' : undefined} style={{ animationDuration: `${(260 / Math.max(30, state.watts)).toFixed(2)}s` }} d="M130 318 H108 V120 H128" fill="none" stroke={live ? 'var(--accent)' : 'rgba(255,255,255,0.25)'} strokeWidth="4" />

      {out('cooler') ? <g {...part('cooler', '쿨러 없음')}>
        <rect className="edge" x="172" y="78" width="108" height="88" rx="8" fill="transparent" stroke="rgba(255,255,255,0.25)" strokeDasharray="6 6" /><text x="226" y="126" textAnchor="middle" {...small}>쿨러 없음</text>
      </g> : <g {...part('cooler', `쿨러: ${COOLERS[rig.cooler].name}`)}>
        {rig.cooler === 'liquid' && <><path d="M214 96 V58 M238 96 V58" stroke="rgba(255,255,255,0.4)" strokeWidth="6" /><rect x="150" y="44" width="150" height="16" rx="4" fill="#20262f" /></>}
        <rect className="edge" x={rig.cooler === 'tower' ? 160 : 172} y={rig.cooler === 'tower' ? 66 : 78} width={rig.cooler === 'tower' ? 132 : 108} height={rig.cooler === 'tower' ? 104 : 88} rx="8" fill={cpuColor} fillOpacity="0.28" stroke={cpuColor} strokeWidth="2" />
        {rig.cooler === 'tower' && Array.from({ length: 11 }, (_, i) => <path key={i} d={`M${168 + i * 11.6} 72 V164`} stroke={cpuColor} strokeOpacity="0.55" strokeWidth="2" />)}
        <Fan x={226} y={rig.cooler === 'tower' ? 118 : 122} r={rig.cooler === 'stock' ? 30 : 38} speed={cpuFan} />
        {live && controls.cpuFanStuck && <text x="226" y="126" textAnchor="middle" fontSize="12" fill="white" stroke="#05070f" strokeWidth="4" paintOrder="stroke">멈춤</text>}
      </g>}
      {out('cpu') ? <g {...part('cpu', 'CPU 없음')}>
        <rect className="edge" x="160" y="176" width="132" height="24" rx="5" fill="transparent" stroke="rgba(255,255,255,0.25)" strokeDasharray="6 6" /><text x="226" y="192" textAnchor="middle" {...small}>빈 소켓 (AM5)</text>
      </g> : <g {...part('cpu', `CPU: ${CPUS[rig.cpu].name}`)}>
        <rect className="edge" x="160" y="176" width="132" height="24" rx="5" fill="#141a22" stroke="rgba(255,255,255,0.2)" />
        <text x="168" y="192" {...text} fontSize={12}>{CPUS[rig.cpu].name}</text>
        <text x="284" y="192" textAnchor="end" {...text} fontSize={12} fill={state.cpuTemp > 70 ? cpuColor : 'white'}>{Math.round(state.cpuTemp)}°C</text>
      </g>}

      <g {...part('memory', out('memory') ? '메모리 없음' : `메모리: ${MEMORY[rig.memory].name}`)}>
        <rect className="edge" x="326" y="58" width="96" height="128" rx="6" fill="transparent" stroke="rgba(255,255,255,0.12)" />
        {[0, 1, 2, 3].map(i => <rect key={i} x={336 + i * 21} y="76" width="12" height="84" rx="2" fill={!out('memory') && (i === 1 || (sticks === 2 && i === (rig.sameChannel ? 0 : 3))) ? `rgba(var(--accent-rgb), ${live ? 0.35 + 0.5 * Math.min(1, state.memoryGb / MEMORY[rig.memory].gb) : 0.3})` : 'rgba(255,255,255,0.05)'} stroke="rgba(255,255,255,0.25)" />)}
        {['A1', 'A2', 'B1', 'B2'].map((slot, i) => <text key={slot} x={342 + i * 21} y="71" textAnchor="middle" {...small} fontSize={9}>{slot}</text>)}
        <text x="374" y="177" textAnchor="middle" {...small}>{out('memory') ? '없음' : MEMORY[rig.memory].name}</text>
      </g>

      <g {...part('gpu', `그래픽: ${GPUS[rig.gpu].name}`)}>
        {rig.gpu === 'none'
          ? <><rect className="edge" x="146" y="212" width="282" height="48" rx="8" fill="transparent" stroke="rgba(255,255,255,0.25)" strokeDasharray="6 6" /><text x="287" y="241" textAnchor="middle" {...small}>빈 그래픽카드 슬롯</text></>
          : <>
            <rect className="edge" x="146" y="212" width="282" height="48" rx="8" fill={gpuColor} fillOpacity="0.25" stroke={gpuColor} strokeWidth="2" />
            {(rig.gpu === 'g120' ? [180] : rig.gpu === 'g220' ? [176, 224] : [172, 216, 260]).map(x => <Fan key={x} x={x} y={236} r={19} speed={live ? 0.2 + 0.8 * state.gpuLoad : 0} />)}
            <text x="420" y="232" textAnchor="end" {...text} fontSize={12}>{GPUS[rig.gpu].name}</text>
            <text x="420" y="250" textAnchor="end" {...text} fontSize={12} fill={state.gpuTemp > 70 ? gpuColor : 'white'}>{Math.round(state.gpuTemp)}°C</text>
          </>}
      </g>

      {out('psu') ? <g {...part('psu', '파워 없음')}>
        <rect className="edge" x="130" y="290" width="150" height="60" rx="8" fill="transparent" stroke="rgba(255,255,255,0.25)" strokeDasharray="6 6" /><text x="205" y="324" textAnchor="middle" {...small}>파워 없음</text>
      </g> : <g {...part('psu', `파워: ${PSUS[rig.psu].name}`)}>
        <rect className="edge" x="130" y="290" width="150" height="60" rx="8" fill="#161a21" stroke={state.halt === 'power' ? 'var(--danger)' : 'rgba(255,255,255,0.3)'} strokeWidth="1.5" />
        <text x="146" y="316" {...text}>파워 {PSUS[rig.psu].name}</text>
        <text x="146" y="335" {...small}>{live ? `지금 ${Math.round(state.watts)} W 공급` : '공급 안 함'}</text>
      </g>}
      {out('disk') ? <g {...part('disk', '저장 장치 없음')}>
        <rect className="edge" x="326" y="290" width="120" height="60" rx="8" fill="transparent" stroke="rgba(255,255,255,0.25)" strokeDasharray="6 6" /><text x="386" y="324" textAnchor="middle" {...small}>저장 장치 없음</text>
      </g> : <g {...part('disk', `저장 장치: ${DISKS[rig.disk].name}`)}>
        <rect className="edge" x="326" y="290" width="120" height="60" rx="8" fill="#161a21" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
        <text x="342" y="316" {...text}>{DISKS[rig.disk].name}</text>
        <text x="342" y="335" {...small}>{state.power === 'booting' ? '읽는 중' : reading ? '페이지 읽는 중' : '대기'}</text>
        {(state.power === 'booting' || reading) && <circle className="animate-pulse" cx="430" cy="304" r="4" fill="var(--warning)" />}
      </g>}
    </svg>
  );
}
