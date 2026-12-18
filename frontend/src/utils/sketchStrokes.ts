/** Hand-drawing strokes kept as points, not as pictures, so undo costs almost no memory
 *  and the whole drawing can be drawn again at any time. */
export type StrokePoint = { x: number; y: number; w: number };
export type Stroke =
  | { kind: 'pen' | 'eraser'; color: string; points: StrokePoint[] }
  // Clears the pad (the picture being redrawn too); undo brings it all back.
  | { kind: 'clear' };

/** Line width at a point: a pen draws thinner when pressed lightly and thicker when pressed hard;
 *  a mouse or a finger always draws the chosen width. */
export function widthAt(base: number, pointerType: string, pressure: number): number {
  if (pointerType !== 'pen' || !(pressure > 0)) return base;
  return base * (0.35 + 1.1 * Math.min(pressure, 1));
}

export type Segment = { from: { x: number; y: number }; ctrl: { x: number; y: number }; to: { x: number; y: number }; w: number };
const mid = (a: StrokePoint, b: StrokePoint) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const at = (p: StrokePoint) => ({ x: p.x, y: p.y });

/** The curve pieces of one stroke: each runs between the middles of two neighbouring moves and
 *  bends through the point between them, so fast strokes come out round instead of jagged.
 *  `upTo` = number of points known so far; with `done` false the last, still-moving piece is left out. */
export function segments(points: StrokePoint[], done = true, from = 0): Segment[] {
  const n = points.length;
  if (n === 0) return [];
  if (n === 1) return done && from === 0 ? [{ from: at(points[0]), ctrl: at(points[0]), to: at(points[0]), w: points[0].w }] : [];
  const out: Segment[] = [];
  // First piece: start of the stroke to the middle of the first move.
  if (from === 0) out.push({ from: at(points[0]), ctrl: at(points[0]), to: mid(points[0], points[1]), w: points[0].w });
  for (let i = Math.max(1, from); i < n - 1; i++) {
    out.push({ from: mid(points[i - 1], points[i]), ctrl: at(points[i]), to: mid(points[i], points[i + 1]), w: points[i].w });
  }
  // Last piece: middle of the last move to where the pen was lifted.
  if (done) out.push({ from: mid(points[n - 2], points[n - 1]), ctrl: at(points[n - 1]), to: at(points[n - 1]), w: points[n - 1].w });
  return out;
}

/** The strokes still on the pad: everything after the last "clear", and whether the
 *  picture being redrawn (if any) still shows. */
export function visibleStrokes(strokes: Stroke[]): { base: boolean; strokes: Exclude<Stroke, { kind: 'clear' }>[] } {
  let start = 0;
  for (let i = strokes.length - 1; i >= 0; i--) if (strokes[i].kind === 'clear') { start = i + 1; break; }
  return {
    base: start === 0,
    strokes: strokes.slice(start).filter((s): s is Exclude<Stroke, { kind: 'clear' }> => s.kind !== 'clear'),
  };
}

/** Where a picture goes on the pad: as large as fits, centred, never stretched. */
export function fitInside(width: number, height: number, boxW: number, boxH: number) {
  const scale = Math.min(boxW / width, boxH / height);
  const w = width * scale;
  const h = height * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}
