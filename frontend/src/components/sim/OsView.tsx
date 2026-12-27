import { pagesOf, SLICE, victim, type AppId, type OwnerId } from '../../utils/simOs';
import { APPS, CPUS, DISKS, type Controls, type Rig, type RigState } from '../../utils/simRig';

const LOOK: Record<OwnerId, { short: string; name: string; rgb: string }> = {
  os: { short: '시스템', name: '운영체제', rgb: '120,128,142' },
  game: { short: '게임', name: APPS.game.name, rgb: '57,135,229' },
  render: { short: '변환', name: APPS.render.name, rgb: '217,89,38' },
  browser: { short: '탭', name: '브라우저', rgb: '25,158,112' },
};
const tint = (owner: OwnerId, alpha: number) => ({ backgroundColor: `rgba(${LOOK[owner].rgb},${alpha})`, borderColor: `rgba(${LOOK[owner].rgb},0.9)` });

const Chip = ({ owner, text }: { owner: OwnerId; text: string }) => <span className="shrink-0 whitespace-nowrap rounded border px-1.5 text-xs leading-5" style={tint(owner, 0.25)}>{text}</span>;

function Pick<T extends string | boolean>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (value: T) => void }) {
  return (
    <div className="flex items-center gap-2 text-sm" role="group" aria-label={label}>
      <span className="text-white/65">{label}</span>
      <span className="flex rounded-lg border border-white/15 p-0.5">
        {options.map(([id, name]) => <button key={String(id)} aria-pressed={id === value} onClick={() => onPick(id)} className={`rounded-md px-2 py-0.5 ${id === value ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white'}`}>{name}</button>)}
      </span>
    </div>
  );
}

/** Inside the running system: threads taking turns on the cores, and pages coming into memory and being pushed out. */
export function OsView({ rig, controls, state, onChange }: { rig: Rig; controls: Controls; state: RigState; onChange: (change: Partial<Controls>) => void }) {
  const box = 'rounded-2xl border border-white/12 bg-[#05070f] px-5 py-4 aspect-[640/372]';
  if (state.power !== 'on') return <div className={`${box} flex items-center justify-center text-white/55`}>{state.power === 'off' ? '전원을 켜면 이 안에서 일이 벌어져요.' : state.fault ? '운영체제가 켜지지 못했어요.' : '운영체제를 읽어 오는 중이에요.'}</div>;

  const { os } = state;
  const running: OwnerId[] = ['os', ...(['game', 'render', 'browser'] as AppId[]).filter(app => controls.apps.includes(app))];
  const cores = os.threads.filter(t => t.core !== null).sort((a, b) => a.core! - b.core!);
  const paging = (owner: OwnerId) => os.loads.some(l => l.owner === owner);
  const ready = os.threads.filter(t => t.awake && t.core === null && !paging(t.owner))
    .sort((a, b) => (controls.gameFirst ? Number(b.owner === 'game') - Number(a.owner === 'game') : 0) || a.ranAt - b.ranAt);
  const full = !os.frames.includes(null);
  const next = full ? victim(os.frames, controls.pagePolicy) : -1;
  const load = os.loads[0];
  const coreCount = CPUS[rig.cpu].cores;

  return (
    <div className={`${box} flex flex-col gap-3`}>
      <div>
        <p className="flex justify-between text-sm text-white/70"><span>CPU 코어 {coreCount}개</span><span className="text-xs text-white/50">한 차례 {SLICE}초</span></p>
        <ul className="mt-1.5 grid grid-cols-8 gap-1.5">
          {Array.from({ length: coreCount }, (_, i) => {
            const t = cores.find(c => c.core === i);
            const stuck = t && paging(t.owner);
            return (
              <li key={i} className={`relative h-9 overflow-hidden whitespace-nowrap rounded-md border text-center text-xs leading-8 ${t ? '' : 'border-white/12 text-white/35'}`} style={t ? tint(t.owner, stuck ? 0.1 : 0.4) : undefined}>
                {t ? stuck ? <span className="text-white/60">{LOOK[t.owner].short} 대기</span> : `${LOOK[t.owner].short} ${t.n + 1}` : '쉼'}
                {t && !stuck && <span className="absolute bottom-0 left-0 h-0.5 bg-white/80" style={{ width: `${(100 * Math.max(0, os.sliceLeft)) / SLICE}%` }} />}
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex h-6 items-center gap-1 overflow-hidden"><span className="mr-1 shrink-0 text-sm text-white/65">차례를 기다리는 스레드 {ready.length}</span>
          {ready.slice(0, 9).map(t => <Chip key={`${t.owner}${t.n}`} owner={t.owner} text={`${LOOK[t.owner].short} ${t.n + 1}`} />)}{ready.length > 9 && <span className="text-xs text-white/55">+{ready.length - 9}</span>}
        </div>
      </div>

      <div className="grid grow grid-cols-[minmax(0,1fr)_10.5rem] gap-4">
        <div>
          <p className="flex justify-between text-sm text-white/70"><span>메모리 {os.frames.length} GB</span><span className="text-xs text-white/50">흐릴수록 오래 안 쓴 것</span></p>
          <ul className="mt-1.5 grid grid-cols-8 gap-1">
            {os.frames.map((f, i) => (
              <li key={i} title={f ? `${LOOK[f.owner].name} ${f.page + 1}번 페이지` : '빈 칸'} className={`h-7 overflow-hidden whitespace-nowrap rounded border text-center text-[11px] leading-6 ${f ? '' : 'border-dashed border-white/15'} ${i === next ? 'outline-2 outline-warning' : ''}`}
                style={f ? tint(f.owner, 0.12 + 0.5 * Math.exp(-(state.os.time - f.usedAt) / 6)) : undefined}>{f && <><span className="hidden min-[1360px]:inline">{LOOK[f.owner].short} </span>{f.page + 1}</>}</li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs text-white/60">{full ? <><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm outline-2 outline-warning" /> 다음에 밀려날 페이지</> : `빈 칸 ${os.frames.filter(f => !f).length}개`}</p>
        </div>
        <div className="text-sm">
          <p className="text-white/70">저장 장치에서 읽기</p>
          <div className="mt-1.5 h-12 rounded-md border border-white/12 px-2.5 py-1">
            {load ? <><p>{LOOK[load.owner].short} {load.page + 1}번 페이지</p><span className="mt-1 block h-1 overflow-hidden rounded-full bg-white/15"><span className="block h-full bg-warning" style={{ width: `${100 * (1 - load.left / DISKS[rig.disk].page)}%` }} /></span></> : <p className="leading-9 text-white/45">읽을 것이 없어요</p>}
          </div>
          <dl className="mt-2 space-y-0.5 text-white/65">
            <div className="flex justify-between"><dt>페이지 폴트</dt><dd className="tabular-nums text-white">{os.faults}번</dd></div>
            <div className="flex justify-between"><dt>밀려난 페이지</dt><dd className="tabular-nums text-white">{os.evictions}번</dd></div>
            {running.slice(1).map(owner => <div key={owner} className="flex justify-between"><dt><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: `rgb(${LOOK[owner].rgb})` }} />{LOOK[owner].name}</dt><dd className="tabular-nums">{os.frames.filter(f => f?.owner === owner).length}/{pagesOf(owner)}</dd></div>)}
          </dl>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Pick label="코어 주는 순서" value={controls.gameFirst} options={[[false, '차례대로'], [true, '게임 먼저']]} onPick={gameFirst => onChange({ gameFirst })} />
        <Pick label="밀어낼 페이지" value={controls.pagePolicy} options={[['lru', '오래 안 쓴 것'], ['fifo', '먼저 들어온 것']]} onPick={pagePolicy => onChange({ pagePolicy })} />
      </div>
    </div>
  );
}
