/** A labelled slider. */
export const Knob = ({ label, value, text, range, onChange }: { label: string; value: number; text: string; range: { min: number; max: number; step: number }; onChange: (v: number) => void }) => (
  <label className="block flex-1">
    <span className="flex justify-between text-sm text-white/70"><span>{label}</span><span className="tabular-nums text-white">{text}</span></span>
    <input type="range" min={range.min} max={range.max} step={range.step} value={value} onChange={e => onChange(Number(e.target.value))} aria-label={label} aria-valuetext={text}
      className="slider-thumb-cyan mt-3 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/20" />
  </label>
);
