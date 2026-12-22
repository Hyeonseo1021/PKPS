// Racing your past self: a practice round with the same scope and mode keeps its timeline, and the
// next round runs against it as a ghost ship. Pure, so it can be tested.

export interface Run { at: string; total: number; correct: number; seconds: number; answers: [number, boolean][] }

/** The same scope and the same way of practising race each other. Events and weak-spot picks (a
 *  different set each time) don't. */
export function raceKey(profileId: string, scope: { kind: string } & Record<string, unknown>, mode: string): string | null {
  if (scope.kind === 'event' || scope.kind === 'weak') return null;
  const id = scope.kind === 'planet' ? scope.planetId : scope.kind === 'moon' ? scope.moonId : scope.kind === 'record' ? scope.recordId : '';
  return `pkps.race.${profileId}.${scope.kind}.${String(id ?? '')}.${mode}`;
}

/** Share of the round the ghost had answered after `seconds`. */
export function ghostShare(run: Run, seconds: number): number {
  if (!run.total) return 0;
  return Math.min(1, run.answers.filter(([t]) => t <= seconds).length / run.total);
}

export function timeText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return s >= 60 ? `${Math.floor(s / 60)}분 ${s % 60}초` : `${s}초`;
}

/** One line on how this round went against the last one. */
export function verdict(prev: Run, now: Run): string {
  const rate = (r: Run) => (r.total ? r.correct / r.total : 0);
  const better = rate(now) - rate(prev);
  const faster = prev.seconds - now.seconds;
  const score = better > 0.001 ? `정답률이 ${Math.round(better * 100)}%p 올랐고` : better < -0.001 ? `정답률은 ${Math.round(-better * 100)}%p 내려갔지만` : '정답률은 같고';
  const time = Math.abs(faster) < 2 ? '시간은 비슷해요.' : faster > 0 ? `${timeText(faster)} 빨라졌어요.` : `${timeText(-faster)} 더 걸렸어요.`;
  const win = better > 0.001 || (Math.abs(better) <= 0.001 && faster >= 2);
  return `${win ? '과거의 나를 이겼어요! ' : ''}${score} ${time}`;
}

export function readRun(key: string): Run | null {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as Run : null; } catch { return null; }
}
export function saveRun(key: string, run: Run) {
  try { localStorage.setItem(key, JSON.stringify(run)); } catch { /* not kept */ }
}
