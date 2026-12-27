import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeCurrent, judgePower, measure, OHMS } from '../src/utils/simCircuit.ts';
import { EMPTY_BUILD, hasParts, PARTS, place, SLOT_NAMES } from '../src/utils/simPc.ts';
import { SIMULATIONS, simulationById } from '../src/utils/simCatalog.ts';
import { noteForSim, simIdOf, simNote, simResult } from '../src/utils/sim.ts';

const put = (build, ...moves) => moves.reduce((b, [part, slot]) => {
  const r = place(b, part, slot);
  assert.ok(r.ok, `${part} -> ${slot}: ${r.message}`);
  return r.build;
}, build);
const steps = (from, to, by) => Array.from({ length: (to - from) / by + 1 }, (_, i) => from + i * by);

test('ohm, series, parallel and power', () => {
  const one = { volts: 5, ohms: 250, second: null };
  assert.equal(measure(one).amps, 0.02);
  assert.equal(measure({ ...one, second: { ohms: 250, join: 'series' } }).amps, 0.01);
  assert.equal(measure({ ...one, second: { ohms: 250, join: 'parallel' } }).amps, 0.04);
  assert.equal(measure({ ...one, ohms: 100 }).watts, 0.25);
  assert.equal(measure({ ...one, volts: 0 }).amps, 0);
});

test('each adjusting mission has exactly one answer on the slider, and does not start on it', () => {
  const answers = {};
  for (const m of simulationById('circuit').missions.filter(m => m.kind === 'adjust')) {
    const judge = ohms => ('amps' in m.target ? judgeCurrent({ ...m.start, ohms }, m.target.amps) : judgePower({ ...m.start, ohms }, m.target.maxWatts));
    answers[m.id] = steps(OHMS.min, OHMS.max, OHMS.step).filter(ohms => judge(ohms).ok);
    assert.equal(judge(m.start.ohms).ok, false);
  }
  assert.deepEqual(answers, { ohm: [250], power: [100] });
});

test('the marked prediction is what the physics gives', () => {
  for (const m of simulationById('circuit').missions.filter(m => m.kind === 'predict')) {
    const ratio = measure(m.after).amps / measure(m.start).amps;
    assert.equal(m.options[m.answer], { 2: '두 배가 돼요', 1: '그대로예요', 0.5: '절반이 돼요' }[ratio], m.id);
  }
});

test('the whole PC can be built mission by mission', () => {
  const moves = {
    cpu: [['cpu-am5', 'cpu']], ram: [['ram-ddr5-1', 'A2']], dual: [['ram-ddr5-2', 'B2']],
    cooler: [['paste', 'cpu'], ['cooler', 'cooler']], cards: [['gpu', 'x16'], ['ssd', 'm2']], power: [['psu-650', 'power']],
  };
  let build = EMPTY_BUILD;
  for (const m of simulationById('pc-build').missions) {
    assert.equal(hasParts(build, m.goal), false, m.id);
    assert.ok(m.goal.every(id => m.tray.includes(id)));
    build = put(build, ...moves[m.id]);
    assert.ok(hasParts(build, m.goal), m.id);
  }
});

test('wrong parts and places are refused with the right reason, and change nothing', () => {
  const cpu = put(EMPTY_BUILD, ['cpu-am5', 'cpu']);
  const ram = put(cpu, ['ram-ddr5-1', 'A2']);
  const cases = [
    [EMPTY_BUILD, 'cpu-lga1700', 'cpu', /LGA1700/], [EMPTY_BUILD, 'cpu-am5', 'm2', /소켓/],
    [cpu, 'ram-ddr4', 'A2', /홈의 위치/], [ram, 'ram-ddr5-2', 'A1', /같은 채널/], [ram, 'ram-ddr5-2', 'A2', /이미/],
    [cpu, 'cooler', 'cooler', /그리스를 먼저/], [EMPTY_BUILD, 'paste', 'cpu', /CPU를 먼저/],
    [cpu, 'gpu', 'x1', /x16/], [cpu, 'ssd', 'x16', /M\.2/],
    [cpu, 'psu-300', 'power', /출력이 작아요/], [cpu, 'psu-450', 'power', /여유가 적어요/],
  ];
  for (const [build, part, slot, why] of cases) {
    const r = place(build, part, slot);
    assert.equal(r.ok, false, `${part} ${slot}`);
    assert.match(r.message, why);
    assert.equal(r.build, build);
  }
  // No part and slot pair is left without an answer.
  for (const part of Object.keys(PARTS)) for (const slot of Object.keys(SLOT_NAMES)) assert.ok(place(ram, part, slot).message);
});

test('the cooler can be dropped on the CPU itself', () => {
  const ready = put(EMPTY_BUILD, ['cpu-am5', 'cpu'], ['paste', 'cpu']);
  assert.equal(put(ready, ['cooler', 'cpu']).slots.cooler, 'cooler');
});

test('any two channels make dual channel', () => {
  const cpu = put(EMPTY_BUILD, ['cpu-am5', 'cpu']);
  for (const [a, b] of [['A1', 'B1'], ['A2', 'B1'], ['B2', 'A1']]) put(cpu, ['ram-ddr5-1', a], ['ram-ddr5-2', b]);
});

test('scores by missions right the first time', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(missed => simResult(6, missed).score), [5, 4, 4, 3, 2, 2, 1]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(missed => simResult(5, missed).score), [5, 4, 3, 3, 2, 1]);
  assert.equal(simResult(6, 2).passed, true);
  assert.equal(simResult(6, 3).passed, false);
});

test('a result finds its note again', () => {
  const note = { id: 'r1', ...simNote(SIMULATIONS[0], 'm1', ['ram'], 4) };
  assert.equal(simIdOf(note), 'pc-build');
  assert.match(note.content, /메모리 고르기.*이번에 헷갈림/);
  assert.equal(note.content.match(/헷갈림/g).length, 1);
  assert.equal(note.understandingLevel, 75);
  assert.equal(noteForSim([note], { id: 'pc-build' }, 'm1').id, 'r1');
  assert.equal(noteForSim([note, { ...note, id: 'r2' }], { id: 'pc-build' }, 'm1', 'r2').id, 'r2');
  assert.equal(noteForSim([note], { id: 'pc-build' }, 'other'), null);
  assert.equal(noteForSim([note], { id: 'circuit' }, 'm1'), null);
  assert.equal(noteForSim([note], { id: 'note:r1', recordId: 'r1' }, 'm1').id, 'r1');
  assert.equal(noteForSim([note], { id: 'note:x', recordId: 'x' }, 'm1'), null);
  assert.equal(simIdOf({ sourceType: 'Simulation', sourceMetadata: '{broken' }), null);
  assert.equal(simIdOf({ sourceType: 'Blank', sourceMetadata: '{"simId":"pc-build"}' }), null);
});

test('mission ids are unique within a simulation', () => {
  for (const sim of SIMULATIONS) assert.equal(new Set(sim.missions.map(m => m.id)).size, sim.missions.length);
});
