import assert from 'node:assert/strict';
import test from 'node:test';
import { dDay, examStatus, nextExam } from '../src/utils/exam.ts';

const now = new Date(2026, 11, 15, 12).getTime();
const planet = (id, examDate, extra = {}) => ({ id, name: id, difficulty: 1, orbitRadius: 1, orbitSpeed: 1, initialAngle: 0, color: '#000000', moons: [{ id: `${id}-m` }], examDate, ...extra });
const note = (id, nextReviewDate, extra = {}) => ({ id, moonId: 'p-m', title: id, summary: '', content: '', tags: [], understandingLevel: 50, createdAt: '2026-12-01', updatedAt: '2026-12-01', nextReviewDate, ...extra });

test('counts what is left before the exam and a daily pace', () => {
  const status = examStatus(planet('p', '2026-12-20', { examName: '기말' }), [
    note('due', '2026-12-14'), note('soon', '2026-12-19'), note('after', '2026-12-25'),
    note('memo', '2026-12-14', { sourceType: 'Memo' }), note('other', '2026-12-14', { moonId: 'x' }),
  ], [
    { id: 't1', planetId: 'p', term: 'a', definition: '', createdAt: '', updatedAt: '' },
    { id: 't2', planetId: 'p', term: 'b', definition: '', nextReviewDate: '2026-12-22', createdAt: '', updatedAt: '' },
  ], now);
  assert.deepEqual(status, { date: '2026-12-20', name: '기말', daysLeft: 5, remaining: 3, perDay: 1 });
});

test('no exam, exam day and past exams', () => {
  assert.equal(examStatus(planet('p', null), [], [], now), null);
  assert.equal(examStatus(planet('p', '2026-12-15'), [note('due', '2026-12-14')], [], now).remaining, 0);
  assert.equal(examStatus(planet('p', '2026-12-10'), [], [], now).daysLeft, -5);
  assert.deepEqual([dDay(0), dDay(3), dDay(-2)], ['D-day', 'D-3', 'D+2']);
});

test('the nearest exam ahead is chosen', () => {
  const found = nextExam([planet('a', '2026-12-30'), planet('b', '2026-12-18'), planet('c', '2026-12-01'), planet('d', null)], now);
  assert.equal(found.planet.id, 'b');
  assert.equal(found.daysLeft, 3);
  assert.equal(nextExam([planet('c', '2026-12-01')], now), null);
});
