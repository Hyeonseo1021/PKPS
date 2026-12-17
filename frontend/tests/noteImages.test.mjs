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

test('blank lines at the end of a note are dropped', async () => {
  const { trimTrailingBlankLines } = await import('../src/utils/noteImages.ts');
  assert.equal(trimTrailingBlankLines('<p>글</p><p><br></p><p><br></p>'), '<p>글</p>');
  assert.equal(trimTrailingBlankLines('<p>글</p><p><br></p><p>끝</p>'), '<p>글</p><p><br></p><p>끝</p>');
  assert.equal(trimTrailingBlankLines('<p><br></p>'), '');
  assert.equal(trimTrailingBlankLines('<p>a</p> <p>&nbsp;</p>'), '<p>a</p>');
});
