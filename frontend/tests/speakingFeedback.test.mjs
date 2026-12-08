import assert from 'node:assert/strict';
import test from 'node:test';
import { speakingFeedback } from '../src/utils/speakingFeedback.ts';

test('nothing spoken gives no feedback', () => {
  assert.equal(speakingFeedback([], 'ko'), null);
  assert.equal(speakingFeedback([{ text: '', duration: 3, speechDuration: 0 }], 'ko'), null);
});

test('Korean pace counts syllables and finds fillers but not ordinary words', () => {
  // 30 syllables in 6 seconds of speech = 300 syllables per minute.
  const text = '음 과적합은 어 그 모델이 데이터를 외우는 거예요 그러니까 새 데이터는 못 맞혀요 음';
  const result = speakingFeedback([{ text, duration: 10, speechDuration: 6, pauses: 1 }], 'ko');
  assert.equal(result.rateUnit, '음절/분');
  assert.equal(result.pace, 'good');
  assert.deepEqual(result.fillers, [{ word: '음', count: 2 }, { word: '어', count: 1 }, { word: '그러니까', count: 1 }]);
  assert.equal(result.fillerCount, 4);
  assert.equal(result.pauses, 1);
  assert.equal(result.silenceRatio, 0.4);
});

test('English pace in words per minute across answers', () => {
  const result = speakingFeedback([
    { text: 'Um, overfitting is when the model, like, memorises the data.', duration: 5, speechDuration: 4 },
    { text: 'Uh so it fails on new data', duration: 4, speechDuration: 2 },
  ], 'en');
  assert.equal(result.rate, 170); // 17 words in 6 s
  assert.equal(result.pace, 'good');
  assert.equal(result.fillerCount, 3);
});

test('very slow speech is flagged', () => {
  const result = speakingFeedback([{ text: '과적합은 외우는 것', duration: 10, speechDuration: 6 }], 'ko');
  assert.equal(result.pace, 'slow');
});
