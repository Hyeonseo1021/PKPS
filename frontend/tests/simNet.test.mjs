import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newNetState, runNet, START_NET, startFlow, stopFlow } from '../src/utils/simNet.ts';

const play = (change, kinds, seconds, from = newNetState()) => { const set = { ...START_NET, ...change }; return runNet(kinds.reduce((s, k) => startFlow(s, set, k), from), set, seconds); };
const opened = change => play(change, ['page'], 60).page.took;

test('a page opens later over a longer way, even on the fastest line', () => {
  assert.ok(opened({ rate: 30, distance: 1.6 }) > 2.5 * opened({ rate: 30, distance: 0.2 }));
  assert.ok(play({ rate: 30, distance: 1.6 }, ['page'], 60).reached.includes('far'));
  assert.ok(!play({ rate: 30, distance: 0.8 }, ['page'], 60).reached.includes('far'));
});

test('a file fills the line, overflows the router and still arrives in order', () => {
  const s = play({}, ['file'], 60);
  assert.ok(s.reached.includes('overflow') && !s.reached.includes('resend'));
  assert.ok(s.flows.file.have > 200 && s.flows.file.acked <= s.flows.file.have);
});

test('lost packets are sent again, and slow it down a lot', () => {
  const s = play({ loss: 0.05 }, ['file'], 60);
  assert.ok(s.reached.includes('resend') && s.flows.file.have > 30);
  assert.ok(s.flows.file.have < 0.6 * play({}, ['file'], 60).flows.file.have);
  assert.ok(play({ loss: 0.2 }, ['page'], 200).page.took > opened({}));
});

test('a film plays alone but stalls when a file takes the line', () => {
  const alone = play({ rate: 6 }, ['video'], 60);
  assert.ok(alone.flows.video.played > 40 && !alone.log.some(l => l.id === 'stall'));
  assert.ok(play({ rate: 6 }, ['video', 'file'], 90).reached.includes('stall'));
});

test('too many visitors and the server turns requests away, until they leave', () => {
  const set = { visitors: 200 }, full = runNet(newNetState(), { ...START_NET, ...set }, 10);
  const s = play(set, ['page'], 10, full);
  assert.ok(s.page === 'error' && s.reached.includes('crowd') && !s.flows.page);
  assert.equal(typeof play({}, ['page'], 20, runNet(s, START_NET, 15)).page.took, 'number');
});

test('what is stopped leaves nothing on the way', () => {
  const s = stopFlow(play({}, ['file'], 10), 'file');
  assert.deepEqual([s.packets.length, s.queue.length, Object.keys(s.flows).length], [0, 0, 0]);
});
