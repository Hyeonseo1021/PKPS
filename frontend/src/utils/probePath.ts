/** Where the probe is, relative to the planet it left, at a moment of its trip.
 *  It climbs away from the sun, slows down far out and circles there while scanning,
 *  then comes straight home once the report is in. Pure numbers, so it can be tested. */
export const OUT_SECONDS = 5;
const START = 1.1;     // just above the planet's surface
const FAR = 9;         // how far out it goes
const HOME = 0.95;

type V = [number, number, number];
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** `away` is the unit direction from the sun to the planet (y = 0). */
function outward(away: V, seconds: number): V {
  const climb = easeOut(clamp01(seconds / OUT_SECONDS));
  const d = START + (FAR - START) * climb;
  // Sideways (in the orbit plane) so the scan circle is not edge-on to the camera.
  const side: V = [-away[2], 0, away[0]];
  const circling = Math.max(0, seconds - OUT_SECONDS);
  const r = 0.7 * clamp01(circling / 1.5);
  const a = circling * 1.1;
  return [
    away[0] * d + side[0] * Math.cos(a) * r,
    0.25 + 1.6 * climb + Math.sin(a) * r * 0.6,
    away[2] * d + side[2] * Math.cos(a) * r,
  ];
}

export function probeOffset(away: V, launchedAt: number, returningAt: number | null, now: number, returnMs: number): { at: V; scale: number } {
  if (returningAt === null) {
    const seconds = (now - launchedAt) / 1000;
    return { at: outward(away, seconds), scale: clamp01(seconds / 0.6) };
  }
  const from = outward(away, (returningAt - launchedAt) / 1000);
  const t = easeInOut(clamp01((now - returningAt) / returnMs));
  const length = Math.hypot(...from) || 1;
  const home: V = [from[0] / length * HOME, from[1] / length * HOME, from[2] / length * HOME];
  return {
    at: [from[0] + (home[0] - from[0]) * t, from[1] + (home[1] - from[1]) * t, from[2] + (home[2] - from[2]) * t],
    scale: 1 - clamp01((t - 0.85) / 0.15),
  };
}
