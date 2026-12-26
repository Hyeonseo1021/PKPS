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
