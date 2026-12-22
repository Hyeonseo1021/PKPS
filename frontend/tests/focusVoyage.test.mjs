import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toward, subject, clockText, creditSeconds, distanceText, flown, pause, resume, startClock, voyageLog } from '../src/utils/focusVoyage.ts';

test('the clock stops while paused', () => {
  let c = startClock(1000);
  assert.equal(flown(c, 61_000), 60_000);
  c = pause(c, 61_000);
  assert.equal(flown(c, 500_000), 60_000);
  assert.equal(pause(c, 600_000), c);
  c = resume(c, 500_000);
  assert.equal(flown(c, 530_000), 90_000);
  assert.equal(flown(c, 400_000), 60_000);
});

test('clock text rounds the remaining time up', () => {
  assert.equal(clockText(25 * 60_000), '25:00');
  assert.equal(clockText(59_001), '1:00');
  assert.equal(clockText(500), '0:01');
  assert.equal(clockText(-3), '0:00');
  assert.equal(clockText(3_723_000), '1:02:03');
});

test('distance and the radio log follow the flight', () => {
  assert.equal(distanceText(25 * 60_000), '2.5광년');
  assert.equal(distanceText(59_000), '0.0광년');
  const total = 100_000;
  assert.equal(voyageLog(0, total, '물리').length, 1);
  assert.equal(voyageLog(50_000, total, '물리').length, 3);
  assert.equal(voyageLog(total, total, '물리').length, 5);
  assert.match(voyageLog(0, total, '물리')[0], /물리/);
});

test('only voyages of a minute or more are written down', () => {
  assert.equal(creditSeconds(59_000), 0);
  assert.equal(creditSeconds(60_000), 60);
  assert.equal(creditSeconds(25 * 60_000 + 400), 1500);
});

test('particles follow the last syllable', () => {
  assert.equal(toward('물리'), '물리로');
  assert.equal(toward('영어회화'), '영어회화로');
  assert.equal(toward('수학'), '수학으로');
  assert.equal(toward('물질'), '물질로');
  assert.equal(toward('ML'), 'ML(으)로');
  assert.equal(subject('수학'), '수학이');
  assert.equal(subject('물리'), '물리가');
  assert.equal(voyageLog(0, 10, '수학')[0], '수학으로 출발. 항로 고정 완료.');
});

test('and / object particles', async () => {
  const { and, object } = await import('../src/utils/focusVoyage.ts');
  assert.equal(and('편향'), '편향과');
  assert.equal(and('분산'), '분산과');
  assert.equal(and('과적합'), '과적합과');
  assert.equal(and('편향-분산 트레이드오프'), '편향-분산 트레이드오프와');
  assert.equal(object('분산'), '분산을');
  assert.equal(object('정규화'), '정규화를');
});
