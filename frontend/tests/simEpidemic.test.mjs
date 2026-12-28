import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BEDS, ill, infect, newEpidemicState, PEOPLE, runEpidemic, severe, START_RULES, vaccinate, vaccinated } from '../src/utils/simEpidemic.ts';

const play = (rules, shots, seed, days = 120) => {
  let s = newEpidemicState(seed), peak = 0, beds = 0;
  for (let i = 0; i < shots; i++) s = vaccinate(s);
  s = infect(s, 20, 12);
  for (let i = 0; i < days * 10 && s.active; i++) { s = runEpidemic(s, { ...START_RULES, ...(typeof rules === 'function' ? rules(s) : rules) }, 0.1); peak = Math.max(peak, ill(s)); beds = Math.max(beds, severe(s)); }
  return { s, peak, beds };
};

test('left alone it sweeps through the town and fills the beds', () => {
  const { s, beds } = play({}, 0, 9);
  assert.ok(s.reached.includes('wave') && beds > BEDS && !s.reached.includes('flat'));
  assert.equal(ill(s), 0);
});

test('meeting less makes the wave lower', () => {
  assert.ok(play({ contact: 50 }, 0, 9).peak < 0.6 * play({}, 0, 9).peak);
  assert.ok([9, 2, 31, 5, 77].some(seed => play({ contact: 65, masks: 0.5 }, 0, seed).s.reached.includes('flat')));
});

test('with enough vaccinated it dies out by itself, and protects the others', () => {
  const runs = [9, 2, 31, 5, 77].map(seed => play({}, 7, seed).s);
  assert.ok(runs.every(s => s.caught < PEOPLE * 0.15));
  assert.ok(runs.filter(s => s.reached.includes('shield')).length >= 4);
  assert.equal(vaccinated(runs[0]), PEOPLE * 0.7);
});

test('letting go too early brings it back', () => {
  const again = [9, 2, 31].some(seed => { let eased = false; return play(s => { if (ill(s) < s.peak * 0.4 && s.peak > 20) eased = true; return eased || s.time < 8 ? {} : { contact: 10, masks: 1 }; }, 0, seed).s.reached.includes('again'); });
  assert.ok(again);
});
