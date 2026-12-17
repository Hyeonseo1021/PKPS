import test from 'node:test';
import assert from 'node:assert/strict';
import { imageSizeOf, withImageSize } from '../src/utils/noteImages.ts';

test('picture size is read from its class', () => {
  assert.equal(imageSizeOf(''), 'full');
  assert.equal(imageSizeOf('img-m'), 'm');
  assert.equal(imageSizeOf('foo img-s'), 's');
});

test('changing size swaps only the size class', () => {
  assert.equal(withImageSize('', 's'), 'img-s');
  assert.equal(withImageSize('foo img-s', 'l'), 'foo img-l');
  assert.equal(withImageSize('img-m', 'full'), '');
  assert.equal(withImageSize('foo  img-m', 'full'), 'foo');
});
