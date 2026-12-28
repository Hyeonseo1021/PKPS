/** What a mission's screen tells the lab. */
export interface LabAnswer {
  ok: boolean;
  message: string;
  /** The mission is over (right, or a prediction that turned out wrong). */
  finished: boolean;
}

/** An answer button: the right one and a wrong pick stand out once the mission is over. */
export const choiceStyle = (finished: boolean, right: boolean, picked: boolean) =>
  `rounded-xl border px-3 py-3 transition-colors ${finished && right ? 'border-success/70 bg-success/10' : picked ? 'border-danger/60 bg-danger/10' : 'border-white/15 bg-white/[0.04] enabled:hover:border-hologram-cyan/60 disabled:opacity-50'}`;

/** Buttons of the labs without questions: a small one in passing, and one that stays pressed. */
export const quiet = 'rounded-lg px-3 py-1.5 text-sm text-white/70 hover:bg-white/[0.06] hover:text-white';
export const toggle = (on: boolean) => `rounded-xl border px-4 py-2.5 text-left transition-colors ${on ? 'border-hologram-cyan bg-hologram-cyan/15' : 'border-white/15 bg-white/[0.04] hover:border-white/40'}`;
