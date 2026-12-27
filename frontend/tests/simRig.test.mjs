import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CPU_LIMIT, GOALS, newRigState, pressPower, run, START_CONTROLS, START_RIG } from '../src/utils/simRig.ts';

const go = (rig, controls, seconds) => run(pressPower(newRigState()), { ...START_RIG, ...rig }, { ...START_CONTROLS, ...controls }, seconds);


test('it starts after the time its disk needs, and idles cool', () => {
  assert.equal(go({ disk: 'hdd' }, {}, 11).power, 'booting');
  assert.equal(go({ disk: 'hdd' }, {}, 13).power, 'on');
  const idle = go({}, {}, 200);
  assert.ok(idle.cpuTemp < 45 && idle.cpuTemp > START_CONTROLS.room, String(idle.cpuTemp));
});

test('better cooling, more fans and a cooler room each lower the temperature', () => {
  const temp = (rig, controls) => go({ cpu: 'c8', caseFans: 2, ...rig }, { apps: ['render'], ...controls }, 200).cpuTemp;
  assert.ok(temp({ cooler: 'liquid' }) < temp({ cooler: 'tower' }) && temp({ cooler: 'tower' }) < temp({ cooler: 'stock' }));
  assert.ok(temp({ cooler: 'tower', caseFans: 3 }) < temp({ cooler: 'tower', caseFans: 0 }));
  assert.ok(temp({ cooler: 'tower' }, { fan: 100 }) < temp({ cooler: 'tower' }, { fan: 10 }));
  assert.ok(temp({ cooler: 'tower' }, { room: 15 }) < temp({ cooler: 'tower' }, { room: 40 }) - 20);
  assert.ok(temp({ cooler: 'tower', paste: true }) < temp({ cooler: 'tower', paste: false }) - 20);
});

test('a CPU it cannot cool slows down and holds at its limit', () => {
  const s = go({ cpu: 'c16', cooler: 'stock' }, { apps: ['render'] }, 200);
  assert.equal(s.power, 'on');
  assert.ok(s.cpuClock < 0.95 && Math.abs(s.cpuTemp - CPU_LIMIT) < 4, `${s.cpuTemp} ${s.cpuClock}`);
  assert.ok(s.reached.includes('throttle'));
  // Fixing the cause while it runs brings the speed back.
  const cooled = run(s, { ...START_RIG, cpu: 'c16', cooler: 'liquid' }, { ...START_CONTROLS, apps: ['render'] }, 120);
  assert.equal(cooled.cpuClock, 1);
  assert.equal(cooled.log.filter(l => l.id === 'cpu-recover').length, 1);
});

test('with its fan stopped a big CPU cuts out, and can be started again once cool', () => {
  const s = go({ cpu: 'c16' }, { apps: ['render'], cpuFanStuck: true }, 400);
  assert.deepEqual([s.power, s.halt], ['off', 'heat']);
  assert.ok(s.reached.includes('heat'));
  const later = run(s, START_RIG, START_CONTROLS, 600);
  assert.ok(later.cpuTemp < 40);
  assert.equal(run(pressPower(later), START_RIG, START_CONTROLS, 10).power, 'on');
});

test('the slower of the CPU and the card sets the frame rate', () => {
  const fps = (rig, controls) => { const s = go({ psu: 'p850', cooler: 'liquid', ...rig }, { apps: ['game'], ...controls }, 60); return [Math.round(s.fps), s.limit]; };
  assert.deepEqual(fps({ gpu: 'g120' }), [95, 'gpu']);
  assert.deepEqual(fps({ gpu: 'g350' }), [150, 'cpu']);
  assert.deepEqual(fps({ gpu: 'g350' }, { fourK: true }), [78, 'gpu']);
  assert.equal(fps({ memory: 'r8' })[1], 'memory');
  assert.ok(fps({ memory: 'r8', disk: 'hdd' })[0] < fps({ memory: 'r8', disk: 'nvme' })[0] / 2);
});

test('a power supply too small for the spikes cuts out only under load', () => {
  assert.equal(go({ gpu: 'g350', psu: 'p450' }, {}, 60).power, 'on');
  const s = go({ gpu: 'g350', psu: 'p450' }, { apps: ['game'], fourK: true }, 60);
  assert.deepEqual([s.power, s.halt], ['off', 'power']);
  assert.ok(s.log[0].text.includes('순간 전력'));
  assert.equal(go({ gpu: 'g350', psu: 'p650' }, { apps: ['game'], fourK: true }, 60).power, 'on');
});

test('playback speed does not change the outcome', () => {
  const rig = { ...START_RIG, cpu: 'c16' }, controls = { ...START_CONTROLS, apps: ['game', 'render'] };
  let slow = pressPower(newRigState()), fast = slow;
  for (let i = 0; i < 600; i++) slow = run(slow, rig, controls, 0.1);
  for (let i = 0; i < 100; i++) fast = run(fast, rig, controls, 0.6);
  for (const key of ['cpuTemp', 'gpuTemp', 'caseTemp', 'watts', 'fps']) assert.ok(Math.abs(slow[key] - fast[key]) < 0.01, key);
  assert.deepEqual(slow.reached, fast.reached);
});

test('every goal can be reached, and none by the machine it starts with', () => {
  const ways = {
    noboot: [{ out: ['memory'] }, {}],
    smooth: [{ gpu: 'g350' }, { apps: ['game'], fourK: true }],
    both: [{ cpu: 'c8', gpu: 'g220', cooler: 'tower', memory: 'r32', caseFans: 3 }, { apps: ['game', 'render'], gameFirst: true }],
    throttle: [{ cpu: 'c16' }, { apps: ['render'] }],
    heat: [{ cpu: 'c16' }, { apps: ['render'], cpuFanStuck: true }],
    overload: [{ gpu: 'g350', psu: 'p450' }, { apps: ['game'], fourK: true }],
    swap: [{ memory: 'r8' }, { apps: ['game'] }],
    queue: [{ memory: 'r32' }, { apps: ['game', 'render'] }],
  };
  assert.deepEqual(Object.keys(ways), GOALS.map(g => g.id));
  for (const goal of GOALS) {
    assert.ok(go(...ways[goal.id], 400).reached.includes(goal.id), goal.id);
    assert.ok(!go({}, { ...ways[goal.id][1], cpuFanStuck: false, apps: ['game'] }, 200).reached.includes(goal.id), `${goal.id} is too easy`);
  }
});

test('stays within sane numbers whatever is chosen', () => {
  for (const cpu of ['c6', 'c16']) for (const gpu of ['none', 'g350']) for (const memory of ['r8', 'r32']) for (const caseFans of [0, 3]) for (const fan of [0, 100]) for (const room of [15, 40]) {
    const s = go({ cpu, gpu, memory, caseFans, paste: false, psu: 'p850' }, { fan, room, apps: ['game', 'render', 'browser'], cpuFanStuck: fan === 0 }, 200);
    for (const key of ['cpuTemp', 'gpuTemp', 'caseTemp']) assert.ok(s[key] >= room - 0.01 && s[key] < 125, `${key} ${s[key]}`);
    assert.ok(s.cpuLoad <= 1.0001 && s.gpuLoad <= 1.0001 && s.fps >= 0);
  }
});

test('what is missing decides how it fails to start', () => {
  const dead = go({ out: ['psu', 'memory'] }, {}, 5);
  assert.deepEqual([dead.power, dead.log[0].id, dead.watts], ['off', 'no-power', 0]);
  for (const part of ['cpu', 'memory', 'disk']) {
    const s = go({ out: [part] }, { apps: ['game'] }, 60);
    assert.deepEqual([s.power, s.fault, s.fps, s.log.length], ['booting', part, 0, 1]);
  }
  const fixed = run(pressPower(pressPower(go({ out: ['disk'] }, {}, 20))), START_RIG, START_CONTROLS, 10);
  assert.deepEqual([fixed.power, fixed.fault], ['on', null]);
  assert.equal(go({ out: ['cooler'] }, { apps: ['render'] }, 120).halt, 'heat');
});

test('two sticks on one channel hold the CPU back', () => {
  const fps = sameChannel => go({ gpu: 'g350', psu: 'p850', cooler: 'liquid', sameChannel }, { apps: ['game'] }, 60).fps;
  assert.ok(fps(true) < fps(false) * 0.85);
});
