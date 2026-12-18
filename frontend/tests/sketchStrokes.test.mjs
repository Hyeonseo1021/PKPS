import assert from 'node:assert/strict';
import test from 'node:test';
import { fitInside, segments, visibleStrokes, widthAt } from '../src/utils/sketchStrokes.ts';

const p = (x, y, w = 8) => ({ x, y, w });

test('a pen follows pressure, a mouse keeps the chosen width', () => {
  assert.equal(widthAt(8, 'mouse', 0.5), 8);
  assert.equal(widthAt(8, 'touch', 1), 8);
  assert.equal(widthAt(8, 'pen', 0), 8); // no pressure reported
  assert.ok(widthAt(8, 'pen', 0.1) < 8);
  assert.ok(widthAt(8, 'pen', 1) > 8);
  assert.equal(widthAt(8, 'pen', 5), widthAt(8, 'pen', 1));
});

test('a tap is a dot', () => {
  assert.deepEqual(segments([p(5, 5)]), [{ from: { x: 5, y: 5 }, ctrl: { x: 5, y: 5 }, to: { x: 5, y: 5 }, w: 8 }]);
  assert.deepEqual(segments([p(5, 5)], false), []);
});

test('pieces join end to end and run from the first to the last point', () => {
  const pts = [p(0, 0), p(10, 0), p(10, 10), p(0, 10)];
  const all = segments(pts);
  assert.deepEqual(all[0].from, { x: 0, y: 0 });
  assert.deepEqual(all.at(-1).to, { x: 0, y: 10 });
  for (let i = 1; i < all.length; i++) assert.deepEqual(all[i].from, all[i - 1].to);
  assert.deepEqual(all[2].ctrl, { x: 10, y: 10 });
});

test('drawing as it goes gives the same pieces as drawing it all again', () => {
  const pts = [p(0, 0), p(4, 1), p(9, 3), p(12, 8), p(13, 14)];
  const live = [];
  for (let n = 2; n <= pts.length; n++) live.push(...segments(pts.slice(0, n), false, n === 2 ? 0 : n - 2));
  live.push(...segments(pts, true, pts.length - 1).slice(-1));
  assert.deepEqual(live, segments(pts));
});

test('clear hides what came before it, picture included; undoing it brings them back', () => {
  const a = { kind: 'pen', color: '#fff', points: [p(1, 1)] };
  const b = { kind: 'eraser', color: '#fff', points: [p(2, 2)] };
  assert.deepEqual(visibleStrokes([a, b]), { base: true, strokes: [a, b] });
  assert.deepEqual(visibleStrokes([a, { kind: 'clear' }, b]), { base: false, strokes: [b] });
  assert.deepEqual(visibleStrokes([a, { kind: 'clear' }]), { base: false, strokes: [] });
});

test('an old smaller sketch is scaled up to fit, centred, without stretching', () => {
  assert.deepEqual(fitInside(800, 500, 1600, 1000), { x: 0, y: 0, w: 1600, h: 1000 });
  assert.deepEqual(fitInside(500, 500, 1600, 1000), { x: 300, y: 0, w: 1000, h: 1000 });
});
