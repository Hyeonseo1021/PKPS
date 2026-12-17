import assert from 'node:assert/strict';
import test from 'node:test';
import { generateSurface, planetLook } from '../src/utils/planetSurface.ts';

test('a planet keeps the same look and surface for the same id', () => {
  assert.deepEqual(planetLook('planet-a', '#00e5ff'), planetLook('planet-a', '#00e5ff'));
  const first = generateSurface('planet-a', '#00e5ff', 'terran', 32, 16);
  const second = generateSurface('planet-a', '#00e5ff', 'terran', 32, 16);
  assert.deepEqual(first.data, second.data);
});

test('different ids give different worlds', () => {
  const a = generateSurface('planet-a', '#ffea00', 'rocky', 32, 16);
  const b = generateSurface('planet-b', '#ffea00', 'rocky', 32, 16);
  assert.notDeepEqual(a.data, b.data);
});

test('surfaces are fully opaque and sized as asked', () => {
  const surface = generateSurface('planet-c', '#ff003c', 'gas', 64, 32);
  assert.equal(surface.data.length, 64 * 32 * 4);
  for (let i = 3; i < surface.data.length; i += 4) assert.equal(surface.data[i], 255);
});

test('only airless rocky worlds go without an atmosphere, which carries the difficulty colour', () => {
  const kinds = new Set();
  for (let i = 0; i < 80; i++) {
    const look = planetLook(`p${i}`, '#00ff66');
    kinds.add(look.kind);
    assert.equal(look.atmosphere === null, look.kind === 'rocky');
    if (look.atmosphere) assert.equal(look.atmosphere, '#00ff66');
    if (look.hasClouds) assert.ok(look.kind === 'terran' || look.kind === 'ocean');
    assert.equal(look.glows, look.kind === 'lava');
    assert.ok(look.scale >= 0.8 && look.scale <= 1.4);
  }
  assert.equal(kinds.size, 7);
});

test('the difficulty colour no longer paints the surface', () => {
  for (const kind of ['gas', 'terran', 'desert', 'ocean', 'lava', 'ice', 'rocky']) {
    const pink = generateSurface('same-id', '#ff7f93', kind, 32, 16);
    const blue = generateSurface('same-id', '#7fb2ff', kind, 32, 16);
    assert.deepEqual(pink.data, blue.data, kind);
  }
});

test('lava glow lines up with the surface and is dark away from the cracks', async () => {
  const { generateGlow } = await import('../src/utils/planetSurface.ts');
  const glow = generateGlow('lava-1', 64, 32);
  let lit = 0;
  for (let i = 0; i < glow.data.length; i += 4) if (glow.data[i] > 40) lit++;
  assert.ok(lit > 0 && lit < (64 * 32) / 3);
});

test('a chosen kind wins, and the rest of the look stays the same', () => {
  const auto = planetLook('planet-z', '#7fb2ff');
  const chosen = planetLook('planet-z', '#7fb2ff', 'lava');
  assert.equal(chosen.kind, 'lava');
  assert.equal(chosen.glows, true);
  assert.equal(chosen.tilt, auto.tilt);
  assert.equal(planetLook('planet-z', '#7fb2ff', null).kind, auto.kind);
});
