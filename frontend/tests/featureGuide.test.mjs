import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUIDE, searchGuide } from '../src/utils/featureGuide.ts';

test('every feature has a place and a description, names are unique', () => {
  const items = GUIDE.flatMap(s => s.items);
  assert.ok(items.length >= 25);
  assert.equal(new Set(items.map(i => i.name)).size, items.length);
  for (const i of items) assert.ok(i.where && i.what, i.name);
});

test('search by name, extra words and several words', () => {
  assert.deepEqual(searchGuide('').length, GUIDE.length);
  assert.deepEqual(searchGuide('뽀모도로').flatMap(s => s.items.map(i => i.name)), ['집중 항해']);
  assert.ok(searchGuide('캡슐').flatMap(s => s.items).length >= 2);
  assert.deepEqual(searchGuide('응용').flatMap(s => s.items.map(i => i.name)), ['긴급 고장 신고']);
  assert.deepEqual(searchGuide('없는기능'), []);
});
