import type { ReactNode } from 'react';

/** A labelled group of secondary actions, so a long stack of same-looking buttons reads as a few choices. */
export const ActionGroup = ({ label, children, large }: { label: string; children: ReactNode; large?: boolean }) => (
  <section>
    <h3 className={`mb-2 text-white/50 ${large ? 'text-base' : 'text-sm'}`}>{label}</h3>
    <div className="grid grid-cols-2 gap-2">{children}</div>
  </section>
);

/** One action, named plainly. */
export const ActionTile = ({ title, onClick, disabled, wide, large }: { title: string; large?: boolean; onClick: () => void; disabled?: boolean; wide?: boolean }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className={`rounded-2xl border border-white/10 bg-white/[0.04] px-4 text-left ${large ? 'py-3.5' : 'py-3'} transition-colors hover:border-white/30 hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-40 ${wide ? 'col-span-2' : ''}`}
  >
    <span className={`block text-white/90 ${large ? 'text-lg' : 'text-[15px]'}`}>{title}</span>
  </button>
);
