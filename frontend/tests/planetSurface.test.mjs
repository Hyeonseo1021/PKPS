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

test('only atmospheric worlds get an atmosphere colour', () => {
  for (let i = 0; i < 40; i++) {
    const look = planetLook(`p${i}`, '#00ff66');
    assert.equal(look.atmosphere === null, look.kind === 'rocky');
    if (look.hasClouds) assert.equal(look.kind, 'terran');
  }
});
