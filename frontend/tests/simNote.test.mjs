import { test } from 'node:test';
import assert from 'node:assert/strict';
import { josa } from '../src/utils/josa.ts';
import { CHANGES, evaluate, FORMULAS, formulaMissions, judgeTarget } from '../src/utils/simFormula.ts';
import { judgeCase, judgePlace, judgeStep, simulationFromNote } from '../src/utils/simNote.ts';

test('particles', () => {
  assert.equal(josa('저항', '은/는'), '저항은');
  assert.equal(josa('넓이', '을/를'), '넓이를');
  assert.equal(josa('CPI', '이/가'), 'CPI이(가)');
});

test('known values', () => {
  const at = (id, values) => evaluate(FORMULAS.find(f => f.id === id), values);
  assert.equal(at('ohm', { v: 6, r: 2 }), 3);
  assert.equal(at('kinetic', { v: 4, m: 2 }), 16);
  assert.equal(at('transfer', { s: 500, b: 100 }), 40); // 500 MB over 100 Mbps
  assert.equal(at('interest', { p: 100, r: 4, t: 3 }), 12);
  assert.ok(Math.abs(at('gas', { n: 1, t: 300, v: 20 }) - 124.65) < 1e-9); // about 125 kPa
  assert.equal(at('cputime', { n: 10, c: 2, g: 2 }), 10); // 20M cycles at 2 GHz
});

for (const formula of FORMULAS) {
  test(`${formula.id}: the guesses are right and the target has one answer on the slider`, () => {
    const missions = formulaMissions(formula);
    assert.equal(missions.length, formula.inputs.length + 1);
    for (const m of missions) {
      const knob = formula.inputs.find(i => i.key === m.knob);
      const onSlider = v => v >= knob.min && v <= knob.max + 1e-9 && Math.abs(v / knob.step - Math.round(v / knob.step)) < 1e-6;
      if (m.kind === 'predict') {
        const ratio = evaluate(formula, m.after) / evaluate(formula, m.start);
        assert.ok(Math.abs(ratio - [0.5, 2, 4][m.answer]) < 1e-9, CHANGES[m.answer]);
        assert.ok(onSlider(m.start[m.knob]) && onSlider(m.after[m.knob]), m.id);
      } else {
        const count = Math.round((knob.max - knob.min) / knob.step) + 1;
        // Values as a range input reports them.
        const right = Array.from({ length: count }, (_, i) => Number((knob.min + i * knob.step).toFixed(6)))
          .filter(v => judgeTarget(formula, { ...m.start, [m.knob]: v }, m.knob, m.target).ok);
        assert.deepEqual(right, [formula.goal]);
        assert.equal(judgeTarget(formula, m.start, m.knob, m.target).ok, false);
      }
    }
  });
}

test('the hint points towards the target', () => {
  const ohm = FORMULAS.find(f => f.id === 'ohm');
  assert.match(judgeTarget(ohm, { v: 6, r: 10 }, 'r', 1.5).message, /작아요. 저항을 줄여/);
  assert.match(judgeTarget(ohm, { v: 6, r: 2 }, 'r', 1.5).message, /커요. 저항을 키워/);
});

const parts = ['핵', '리보솜', '세포막', '미토콘드리아'].map((name, i) => ({ name, place: `역할 ${i}`, why: `이유 ${i}` }));
const reply = simulation => ({ recordId: 'r1', title: '세포', moonId: 'm1', simulation });

test('a place simulation keeps every part, and leaves the last one out of the missions', () => {
  const sim = simulationFromNote(reply({ kind: 'place', title: '세포의 구조', parts }));
  assert.equal(sim.recordId, 'r1');
  assert.equal(sim.missions.length, 3);
  assert.deepEqual(sim.parts.map(p => p.name).sort(), parts.map(p => p.name).sort());
  assert.deepEqual([...sim.places].sort(), [0, 1, 2, 3]);
  assert.equal(judgePlace(sim.parts, 1, 1).ok, true);
  assert.equal(judgePlace(sim.parts, 1, 2).ok, false);
});

test('a formula, an unknown formula and nothing', () => {
  assert.equal(simulationFromNote(reply({ kind: 'formula', formula: 'ohm' })).missions.length, 3);
  assert.equal(simulationFromNote(reply({ kind: 'formula', formula: 'later' })), null);
  assert.equal(simulationFromNote(reply(null)), null);
});

test('a reason that is also the place is written once', () => {
  const same = parts.map((p, i) => ({ ...p, place: `하는 일 ${i}`, why: `하는 일 ${i}.` }));
  for (const m of simulationFromNote(reply({ kind: 'place', title: '세포의 구조', parts: same })).missions) assert.match(m.concept, /^하는 일 \d\.$/);
});

const steps = ['발생', '적재', '갱신', '재실행'].map((name, i) => ({ name, what: `일 ${i}`, why: `까닭 ${i}` }));
const cases = ['식히기', '덮기', '신고하기', '기다리기'].map((answer, i) => ({ answer, scene: `상황 ${i}`, when: `조건 ${i}`, why: `까닭 ${i}` }));

test('a flow keeps the order of the note and only shuffles what is offered', () => {
  const sim = simulationFromNote(reply({ kind: 'flow', title: '처리', steps }));
  assert.deepEqual(sim.steps, steps);
  assert.deepEqual([...sim.choices].sort(), [0, 1, 2, 3]);
  assert.deepEqual(sim.missions.map(m => m.step), [0, 1, 2]);
  assert.match(sim.missions[1].task, /‘발생’ 다음/);
  assert.equal(judgeStep(steps, 0, 0).message, '일 0.');
  for (let now = 0; now < 3; now++) for (let picked = now; picked < 4; picked++) {
    const result = judgeStep(steps, now, picked);
    assert.equal(result.ok, picked === now);
    // A wrong pick never names the right step.
    if (!result.ok) assert.ok(!result.message.includes(steps[now].name));
  }
});

test('a scenario offers the right answer once among three', () => {
  for (let round = 0; round < 30; round++) {
    const sim = simulationFromNote(reply({ kind: 'scenario', title: '화상', cases }));
    assert.deepEqual(sim.missions.map(m => m.case).sort(), [0, 1, 2, 3]);
    assert.equal(new Set(sim.missions.map(m => m.id)).size, 4);
    for (const m of sim.missions) {
      assert.equal(new Set(m.options).size, 3);
      assert.deepEqual(m.options.filter(o => judgeCase(cases, m.case, o).ok), [m.case]);
    }
  }
  assert.match(judgeCase(cases, 0, 2).message, /까닭 0\. .*까닭 2\./);
});
