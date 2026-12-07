import assert from 'node:assert/strict';
import test from 'node:test';
import { pickVoice } from '../src/utils/voice.ts';

const voices = [
  { name: 'Online English', lang: 'en-GB', localService: false },
  { name: 'Microsoft Heami', lang: 'ko-KR', localService: true },
  { name: 'Microsoft Zira', lang: 'en-US', localService: true },
  { name: 'Online US', lang: 'en-US', localService: false },
];

test('an exact language tag wins, preferring an offline voice', () => {
  assert.equal(pickVoice(voices, 'en-US')?.name, 'Microsoft Zira');
  assert.equal(pickVoice(voices, 'ko-KR')?.name, 'Microsoft Heami');
});

test('another region of the same language is used when the exact tag is missing', () => {
  assert.equal(pickVoice(voices, 'en-AU')?.lang.startsWith('en'), true);
});

test('no voice is chosen for a language that is not installed', () => {
  assert.equal(pickVoice(voices, 'ja-JP'), null);
});
