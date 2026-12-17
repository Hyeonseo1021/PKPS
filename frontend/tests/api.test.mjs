import assert from 'node:assert/strict';
import test from 'node:test';
import { API_ORIGIN, assetsForDisplay, assetsForStorage } from '../src/utils/api.ts';

test('note images are saved without the backend address and shown with it', () => {
  const shown = `<p>a</p><img src="${API_ORIGIN}/assets/abc.png">`;
  const stored = assetsForStorage(shown);
  assert.equal(stored, '<p>a</p><img src="/assets/abc.png">');
  assert.equal(assetsForDisplay(stored), shown);
});

test('older notes with a full or different backend address still show', () => {
  assert.equal(assetsForDisplay('<img src="http://127.0.0.1:9000/assets/x.jpg">'), `<img src="${API_ORIGIN}/assets/x.jpg">`);
  assert.equal(assetsForStorage('<img src="http://localhost:8001/assets/x.jpg">'), '<img src="/assets/x.jpg">');
});

test('other images and links are left alone', () => {
  const html = '<img src="https://example.com/assets/x.png"><a href="/assets/y">y</a>';
  assert.equal(assetsForDisplay(html), html);
  assert.equal(assetsForStorage(html), html);
});

test('a Korean meaning is offered only for questions without Hangul', async () => {
  const { needsKoreanMeaning } = await import('../src/utils/languages.ts');
  assert.equal(needsKoreanMeaning('What is overfitting?'), true);
  assert.equal(needsKoreanMeaning('¿Qué es el sobreajuste?'), true);
  assert.equal(needsKoreanMeaning('과적합이란 무엇인가요?'), false);
  assert.equal(needsKoreanMeaning('Dropout은 왜 쓰나요?'), false);
  assert.equal(needsKoreanMeaning('1 + 1 = ?'), false);
});
