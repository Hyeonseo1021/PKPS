import { useState, type DragEvent } from 'react';
import type { AssembleMission } from '../../utils/simCatalog';
import { EMPTY_BUILD, hasParts, PARTS, place, SLOT_NAMES, type Build, type PartId, type SlotId } from '../../utils/simPc';
import type { LabAnswer } from './lab';

/** Where each slot sits on the board, in percent. Only this and PartFace are about drawing. */
const SPOTS: Record<Exclude<SlotId, 'power'>, { left: number; top: number; width: number; height: number; label: string }> = {
  cooler: { left: 16, top: 5, width: 34, height: 45, label: '쿨러 자리' },
  cpu: { left: 23, top: 17, width: 20, height: 25, label: 'CPU' },
  A1: { left: 58, top: 6, width: 6, height: 46, label: 'A1' },
  A2: { left: 66, top: 6, width: 6, height: 46, label: 'A2' },
  B1: { left: 74, top: 6, width: 6, height: 46, label: 'B1' },
  B2: { left: 82, top: 6, width: 6, height: 46, label: 'B2' },
  m2: { left: 16, top: 56, width: 28, height: 8, label: 'M.2' },
  x16: { left: 8, top: 69, width: 62, height: 10, label: 'PCIe x16' },
  x1: { left: 8, top: 85, width: 18, height: 8, label: 'x1' },
};

const COLORS: Record<string, string> = {
  cpu: 'bg-[#b9c2cf] text-black', ram: 'bg-[#2f6f57] text-white', cooler: 'bg-[#4b5668] text-white', gpu: 'bg-[#4a3f7d] text-white',
  ssd: 'bg-[#1f5a78] text-white', psu: 'bg-[#59616e] text-white',
};

const PartFace = ({ id, tall, plain }: { id: PartId; tall?: boolean; plain?: boolean }) => (
  <span className={`flex h-full w-full items-center justify-center rounded border border-white/30 text-center text-xs leading-tight ${COLORS[PARTS[id].kind]}`}>
    <span style={tall ? { writingMode: 'vertical-rl' } : undefined}>{plain ? '' : tall ? '메모리' : PARTS[id].name}</span>
  </span>
);

/** The board and the parts on the table. Parts go in by dragging, or by choosing one and then its slot. */
export function PcBuildLab({ mission, finished, onAnswer }: { mission: AssembleMission; finished: boolean; onAnswer: (answer: LabAnswer) => void }) {
  const [build, setBuild] = useState<Build>(EMPTY_BUILD);
  const [held, setHeld] = useState<PartId | null>(null);
  const [over, setOver] = useState<SlotId | null>(null);
  const [refused, setRefused] = useState<SlotId | null>(null);

  const drop = (part: PartId | null, slot: SlotId) => {
    setOver(null);
    if (!part || finished) return;
    const result = place(build, part, slot);
    setHeld(null);
    if (!result.ok) {
      setRefused(slot);
      window.setTimeout(() => setRefused(null), 380);
      onAnswer({ ok: false, message: result.message, finished: false });
      return;
    }
    setBuild(result.build);
    onAnswer({ ok: true, message: result.message, finished: hasParts(result.build, mission.goal) });
  };

  const slotProps = (slot: SlotId) => ({
    onClick: () => drop(held, slot),
    onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(slot); },
    onDragLeave: () => setOver(null),
    onDrop: (e: DragEvent) => { e.preventDefault(); drop(held, slot); },
    'aria-label': `${SLOT_NAMES[slot]}${build.slots[slot] ? `, ${PARTS[build.slots[slot]].name} 끼움` : ', 비어 있음'}${slot === 'cpu' && build.pasted ? ', 그리스 바름' : ''}`,
  });
  const frame = (slot: SlotId) => `rounded-md border transition-colors ${refused === slot ? 'defense-miss border-danger' : over === slot ? 'border-hologram-cyan bg-hologram-cyan/25' : held ? 'border-dashed border-hologram-cyan/70 hover:bg-hologram-cyan/15' : 'border-dashed border-white/35'}`;

  const tray = mission.tray.filter(id => !hasParts(build, [id]));
  const psu = build.slots.power;
  const cooled = Boolean(build.slots.cooler);

  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] gap-4 rounded-2xl border border-white/10 bg-[#05070f] p-5">
        <div className="relative aspect-[10/8] max-h-[56vh] w-full rounded-xl border border-[#2f5f56] bg-[#0c2723]">
          <span className="absolute bottom-2 right-3 text-xs text-white/60">메인보드 · AM5 · DDR5</span>
          {(Object.keys(SPOTS) as (keyof typeof SPOTS)[]).map(slot => {
            const { label, ...box } = SPOTS[slot];
            const part = build.slots[slot];
            const ram = /^[AB][12]$/.test(slot);
            return (
              <button key={slot} {...slotProps(slot)} className={`absolute ${frame(slot)} ${slot === 'cooler' && cooled ? 'z-10' : ''}`}
                style={{ left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` }}>
                {part ? <PartFace id={part} tall={ram} plain={slot === 'cpu' && build.pasted} />
                  : <span className={`text-xs text-white/70 ${slot === 'cooler' ? 'absolute left-2 top-1' : ''}`}>{label}</span>}
                {slot === 'cpu' && build.pasted && !cooled && <span className="pointer-events-none absolute inset-[22%] flex items-center justify-center rounded-full bg-white/85 text-[0.65rem] text-black">그리스</span>}
              </button>
            );
          })}
        </div>
        <button {...slotProps('power')} className={`flex h-32 items-center justify-center self-end p-1 text-xs text-white/70 ${frame('power')}`}>
          {psu ? <PartFace id={psu} /> : '파워 자리'}
        </button>
      </div>

      <p className="mt-4 text-sm text-white/60">{finished ? '이 미션의 부품을 모두 끼웠어요.' : held ? '이제 끼울 자리를 고르세요.' : '부품을 끌어다 놓거나, 부품을 고른 뒤 자리를 고르세요.'}</p>
      <ul className="mt-2 flex min-h-20 flex-wrap gap-3">
        {!finished && tray.map(id => (
          <li key={id}>
            <button draggable aria-pressed={held === id} onClick={() => setHeld(h => (h === id ? null : id))}
              onDragStart={e => { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; setHeld(id); }}
              onDragEnd={() => { setHeld(null); setOver(null); }}
              className={`cursor-grab rounded-xl border px-4 py-3 text-left transition-colors ${held === id ? 'border-hologram-cyan bg-hologram-cyan/15' : 'border-white/15 bg-white/[0.04] hover:border-hologram-cyan/60'}`}>
              <span className="block">{PARTS[id].name}</span>
              <span className="block text-sm text-white/60">{PARTS[id].spec}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
