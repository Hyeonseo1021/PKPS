import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ghostShare, raceKey, timeText, verdict } from '../src/utils/race.ts';

const run = (correct, seconds, total = 4) => ({ at: '', total, correct, seconds, answers: [[10, true], [25, false], [40, true], [seconds, true]].slice(0, total) });

test('keys by scope and mode, never for events', () => {
  assert.equal(raceKey('p', { kind: 'moon', moonId: 'm1' }, 'cloze'), 'pkps.race.p.moon.m1.cloze');
  assert.equal(raceKey('p', { kind: 'today' }, 'mixed'), 'pkps.race.p.today..mixed');
  assert.equal(raceKey('p', { kind: 'event', event: {} }, 'quick'), null);
  assert.equal(raceKey('p', { kind: 'weak', recordIds: [], termIds: [] }, 'mixed'), null);
});

test('ghost moves along its timeline', () => {
  const r = run(3, 60);
  assert.equal(ghostShare(r, 5), 0);
  assert.equal(ghostShare(r, 30), 0.5);
  assert.equal(ghostShare(r, 999), 1);
  assert.equal(ghostShare({ ...r, total: 0 }, 10), 0);
});

test('verdicts', () => {
  assert.match(verdict(run(2, 60), run(3, 50)), /^과거의 나를 이겼어요! 정답률이 25%p 올랐고 10초 빨라졌어요\.$/);
  assert.equal(verdict(run(3, 60), run(3, 61)), '정답률은 같고 시간은 비슷해요.');
  assert.equal(verdict(run(3, 60), run(3, 30)), '과거의 나를 이겼어요! 정답률은 같고 30초 빨라졌어요.');
  assert.equal(verdict(run(3, 60), run(2, 130)), '정답률은 25%p 내려갔지만 1분 10초 더 걸렸어요.');
  assert.equal(timeText(59.6), '1분 0초');
});
