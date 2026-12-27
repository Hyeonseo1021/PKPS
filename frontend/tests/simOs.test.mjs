import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newOsState, osTick, victim } from '../src/utils/simOs.ts';

const SETUP = { cores: 6, gb: 16, loadSeconds: 0.1, apps: ['game'], policy: 'lru', gameFirst: false };
const go = (setup, seconds, from = newOsState(setup.gb ?? 16)) => {
  let s = from;
  for (let i = 0; i < seconds * 10; i++) s = osTick(s, { ...SETUP, ...setup }, 0.1);
  return s;
};
const held = (s, owner) => s.frames.filter(f => f?.owner === owner).length;

test('with enough memory each page is fetched once and nothing is pushed out', () => {
  const s = go({ gb: 32, apps: ['game', 'render', 'browser'] }, 120);
  assert.deepEqual([s.faults, s.evictions], [21, 0]);
  assert.equal(new Set(s.frames.filter(Boolean).map(f => `${f.owner}${f.page}`)).size, 24);
});

test('too little memory pushes pages out again and again, but never the system\'s', () => {
  const s = go({ apps: ['game', 'render', 'browser'] }, 120);
  assert.ok(s.evictions > 100 && !s.frames.includes(null));
  assert.equal(held(s, 'os'), 3);
  assert.ok(Math.min(s.flow.game, s.flow.render) < 0.9);
});

test('giving up the page unused for longest faults less than the one that came first', () => {
  const faults = policy => go({ apps: ['game', 'render'], policy }, 300).faults;
  assert.ok(faults('lru') < faults('fifo') * 0.9, `${faults('lru')} ${faults('fifo')}`);
  const frames = [{ owner: 'os', page: 0, loadedAt: 0, usedAt: 0 }, { owner: 'game', page: 0, loadedAt: 1, usedAt: 9 }, { owner: 'game', page: 1, loadedAt: 2, usedAt: 3 }];
  assert.deepEqual([victim(frames, 'fifo'), victim(frames, 'lru')], [1, 2]);
});

test('closing a program frees its memory', () => {
  const s = go({ gb: 32, apps: ['render'] }, 1, go({ gb: 32, apps: ['game', 'render'] }, 30));
  assert.deepEqual([held(s, 'game'), held(s, 'render')], [0, 6]);
});

test('threads take turns on the cores, one each, and putting the game first gives it all it wants', () => {
  const both = { gb: 32, apps: ['game', 'render'] };
  const fair = go(both, 60), first = go({ ...both, gameFirst: true }, 60);
  const used = fair.threads.filter(t => t.core !== null).map(t => t.core);
  assert.deepEqual([...used].sort(), [0, 1, 2, 3, 4, 5]);
  assert.ok(fair.cores.game < 3.5 && first.cores.game > 4.9 && first.cores.render < fair.cores.render);
});
