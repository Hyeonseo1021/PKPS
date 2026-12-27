import { SLICE, victim, type OwnerId } from '../../utils/simOs';
import { APPS, CPUS, DISKS, type Controls, type Rig, type RigState } from '../../utils/simRig';

const LOOK: Record<OwnerId, { short: string; name: string; rgb: string }> = {
  os: { short: '시스템', name: '운영체제', rgb: '120,128,142' },
  game: { short: '게임', name: APPS.game.name, rgb: '57,135,229' },
  render: { short: '변환', name: APPS.render.name, rgb: '217,89,38' },
  browser: { short: '탭', name: '브라우저', rgb: '25,158,112' },
};
const tint = (owner: OwnerId, alpha: number) => ({ backgroundColor: `rgba(${LOOK[owner].rgb},${alpha})`, borderColor: `rgba(${LOOK[owner].rgb},0.9)` });

const Chip = ({ owner, text }: { owner: OwnerId; text: string }) => <span className="shrink-0 whitespace-nowrap rounded border px-2 text-xs leading-5" style={tint(owner, 0.25)}>{text}</span>;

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

/** Inside the running system: threads taking turns on the cores, and pages coming into memory and being pushed out.
 *  A choice shows up once it makes a difference: whose turn it is when threads wait, which page goes when memory is full. */
export function OsView({ rig, controls, state, onChange }: { rig: Rig; controls: Controls; state: RigState; onChange: (change: Partial<Controls>) => void }) {
  const { os } = state;
  const paging = (owner: OwnerId) => os.loads.some(l => l.owner === owner);
  const ready = os.threads.filter(t => t.awake && t.core === null && !paging(t.owner))
    .sort((a, b) => (controls.gameFirst ? Number(b.owner === 'game') - Number(a.owner === 'game') : 0) || a.ranAt - b.ranAt);
  const full = !os.frames.includes(null);
  const next = full ? victim(os.frames, controls.pagePolicy) : -1;
  const load = os.loads[0];

  return (
    <div className="flex aspect-[640/372] flex-col justify-between gap-5 rounded-2xl border border-white/12 bg-[#05070f] px-7 py-6">
      <div>
        <div className="flex h-9 items-center justify-between"><h2>CPU 코어</h2>
          {controls.apps.includes('game') && controls.apps.includes('render') && <Pick label="먼저 줄 곳" value={controls.gameFirst} options={[[false, '차례대로'], [true, '게임']]} onPick={gameFirst => onChange({ gameFirst })} />}
        </div>
        <ul className="mt-2 grid grid-cols-8 gap-2">
          {Array.from({ length: CPUS[rig.cpu].cores }, (_, i) => {
            const t = os.threads.find(c => c.core === i);
            const stuck = t && paging(t.owner);
            return (
              <li key={i} title={stuck ? '페이지를 기다리느라 멈춰 있어요' : undefined} className={`relative h-10 overflow-hidden whitespace-nowrap rounded-md border text-center text-sm leading-9 ${t ? '' : 'border-white/12'}`} style={t ? tint(t.owner, stuck ? 0.08 : 0.45) : undefined}>
                {t && <span className={stuck ? 'text-white/45' : ''}>{LOOK[t.owner].short}</span>}
                {t && !stuck && <span className="absolute bottom-0 left-0 h-0.5 bg-white/80" style={{ width: `${(100 * Math.max(0, os.sliceLeft)) / SLICE}%` }} />}
              </li>
            );
          })}
        </ul>
        <div className="mt-3 flex h-6 items-center gap-1.5 overflow-hidden text-sm text-white/60">
          {ready.length > 0 && <><span className="mr-1 shrink-0">기다리는 줄</span>{ready.slice(0, 7).map(t => <Chip key={`${t.owner}${t.n}`} owner={t.owner} text={LOOK[t.owner].short} />)}{ready.length > 7 && <span>+{ready.length - 7}</span>}</>}
        </div>
      </div>

      <div>
        <div className="flex h-9 items-center justify-between"><h2>메모리</h2>
          {full && <Pick label="밀어낼 것" value={controls.pagePolicy} options={[['lru', '오래 안 쓴 것'], ['fifo', '먼저 온 것']]} onPick={pagePolicy => onChange({ pagePolicy })} />}
        </div>
        <ul className="mt-2 grid grid-cols-8 gap-1.5">
          {os.frames.map((f, i) => (
            <li key={i} title={f ? `${LOOK[f.owner].name} ${f.page + 1}번 페이지${i === next ? ', 다음에 밀려나요' : ''}` : '빈 칸'} className={`${os.frames.length > 16 ? 'h-6 text-xs leading-5' : 'h-8 text-sm leading-7'} overflow-hidden whitespace-nowrap rounded border text-center ${f ? '' : 'border-dashed border-white/15'} ${i === next ? 'outline-2 outline-warning' : ''}`}
              style={f ? tint(f.owner, 0.12 + 0.5 * Math.exp(-(os.time - f.usedAt) / 6)) : undefined}>{f && LOOK[f.owner].short}</li>
          ))}
        </ul>
        <p className="mt-3 h-6 truncate text-sm text-white/60">{load
          ? <><span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-warning" />{LOOK[load.owner].name}의 페이지를 {DISKS[rig.disk].name}에서 읽는 중</>
          : full ? '테두리가 있는 칸이 다음에 밀려나요.' : ''}{os.evictions > 0 && <span className="ml-3">페이지 폴트 {os.faults}번</span>}</p>
      </div>
    </div>
  );
}
