import type { ReactNode } from 'react';

/** A labelled group of secondary actions, so a long stack of same-looking buttons reads as a few choices. */
export const ActionGroup = ({ label, children }: { label: string; children: ReactNode }) => (
  <section>
    <h3 className="mb-2 text-sm text-white/55">{label}</h3>
    <div className="grid grid-cols-2 gap-2">{children}</div>
  </section>
);

/** One action: a name and a line saying what it does. */
export const ActionTile = ({ title, desc, onClick, disabled, wide }: { title: string; desc: string; onClick: () => void; disabled?: boolean; wide?: boolean }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className={`rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-left transition-colors hover:border-white/20 hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-40 ${wide ? 'col-span-2' : ''}`}
  >
    <span className="block text-[15px] text-white/92">{title}</span>
    <span className="mt-0.5 block text-xs leading-5 text-white/50">{desc}</span>
  </button>
);
