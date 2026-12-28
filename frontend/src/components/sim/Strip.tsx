/** One number over time. Each has its own scale, so the shapes can be compared and the numbers read. */
export function Strip({ name, value, points, color, room = 120 }: { name: string; value: string; points: number[]; color: string; room?: number }) {
  const top = Math.max(1e-6, ...points) * 1.1;
  const x = (i: number) => 100 - (points.length - 1 - i) * (100 / room);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${(30 - (28 * p) / top).toFixed(1)}`).join(' ');
  return (
    <div className="flex items-center gap-4">
      <p className="w-24 shrink-0 text-sm text-white/70">{name}<span className="block text-lg tabular-nums leading-6 text-white">{value}</span></p>
      <svg viewBox="0 0 100 31" preserveAspectRatio="none" className="h-12 min-w-0 flex-1 border-b border-white/15" aria-hidden="true">
        <path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}
