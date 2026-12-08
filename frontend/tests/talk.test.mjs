import assert from 'node:assert/strict';
import test from 'node:test';
import { formatClock, timeVerdict } from '../src/utils/talk.ts';

test('clock format', () => {
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(185.4), '3:05');
  assert.equal(formatClock(-3), '0:00');
});

test('talk length within 15 percent is on time', () => {
  assert.deepEqual(timeVerdict(200, 3), { label: '시간 딱 맞음', onTime: true });
  assert.deepEqual(timeVerdict(120, 3), { label: '1:00 짧음', onTime: false });
  assert.deepEqual(timeVerdict(250, 3), { label: '1:10 넘김', onTime: false });
});

test('short talks get at least 20 seconds of slack', () => {
  assert.equal(timeVerdict(78, 1).onTime, true);
  assert.equal(timeVerdict(85, 1).onTime, false);
});
