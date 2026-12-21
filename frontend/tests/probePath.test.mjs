import assert from 'node:assert/strict';
import test from 'node:test';
import { OUT_SECONDS, probeOffset } from '../src/utils/probePath.ts';

const away = [1, 0, 0];
const dist = v => Math.hypot(...v);

test('the probe climbs away from the planet, then circles far out', () => {
  const start = probeOffset(away, 0, null, 0, 2600);
  const mid = probeOffset(away, 0, null, 2000, 2600);
  const out = probeOffset(away, 0, null, OUT_SECONDS * 1000, 2600);
  assert.ok(dist(start.at) < 1.5 && start.scale === 0);
  assert.ok(dist(mid.at) > dist(start.at) && dist(out.at) > dist(mid.at));
  assert.ok(out.at[0] > 3, 'goes outward, away from the sun');
  assert.ok(Math.abs(out.at[2]) > 4, 'and sideways, so the planet does not hide it');
  assert.ok(out.at[1] > 1.2, 'and up');
  const a = probeOffset(away, 0, null, 9000, 2600).at;
  const b = probeOffset(away, 0, null, 10000, 2600).at;
  assert.notDeepEqual(a, b, 'keeps moving while it scans');
  assert.ok(Math.abs(dist(a) - dist(b)) < 1.5);
});

test('coming home starts where it was and ends at the planet, out of sight', () => {
  const before = probeOffset(away, 0, null, 12000, 2600).at;
  const turn = probeOffset(away, 0, 12000, 12000, 2600);
  assert.deepEqual(turn.at.map(x => x.toFixed(6)), before.map(x => x.toFixed(6)));
  const landed = probeOffset(away, 0, 12000, 12000 + 2600, 2600);
  assert.ok(Math.abs(dist(landed.at) - 0.95) < 1e-9);
  assert.equal(landed.scale, 0);
  assert.equal(probeOffset(away, 0, 12000, 13000, 2600).scale, 1);
});
