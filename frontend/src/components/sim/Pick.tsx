/** One of a few, side by side. */
export function Pick<T extends string | number | boolean>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (value: T) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm" role="group" aria-label={label}>
      <span className="shrink-0 text-white/70">{label}</span>
      <span className="flex rounded-lg border border-white/15 p-0.5">
        {options.map(([id, name]) => <button key={String(id)} aria-pressed={id === value} onClick={() => onPick(id)} className={`whitespace-nowrap rounded-md px-2.5 py-1 ${id === value ? 'bg-white/15 text-white' : 'text-white/50 hover:text-white'}`}>{name}</button>)}
      </span>
    </div>
  );
}
