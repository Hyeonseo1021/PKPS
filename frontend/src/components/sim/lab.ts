/** What a mission's screen tells the lab. */
export interface LabAnswer {
  ok: boolean;
  message: string;
  /** The mission is over (right, or a prediction that turned out wrong). */
  finished: boolean;
}
