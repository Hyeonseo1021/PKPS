import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWeeklyReport, weekKey } from '../src/utils/weeklyReport.ts';

const NOW = new Date(2026, 11, 21, 15, 0).getTime(); // Monday 21 Dec 2026
const day = (offset) => { const d = new Date(2026, 11, 21 + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const note = (id, moonId, extra = {}) => ({ id, moonId, title: id, summary: '', content: '', tags: [], understandingLevel: 80, createdAt: `${day(-30)}T10:00:00Z`, updatedAt: `${day(-1)}T10:00:00Z`, ...extra });
const planets = [
  { id: 'p1', name: '머신러닝', difficulty: 3, orbitRadius: 1, orbitSpeed: 1, initialAngle: 0, color: '#fff', examDate: day(5), examName: '중간고사',
    moons: [{ id: 'm1', name: '회귀', difficulty: 1, orbitRadius: 1, orbitSpeed: 1, initialAngle: 0, color: '#fff' },
            { id: 'm2', name: '분류', difficulty: 1, orbitRadius: 1, orbitSpeed: 1, initialAngle: 0, color: '#fff' },
            { id: 'm3', name: '군집', difficulty: 1, orbitRadius: 1, orbitSpeed: 1, initialAngle: 0, color: '#fff' }] },
];

test('weekKey is the Monday of the week', () => {
  assert.equal(weekKey(NOW), '2026-12-21');
  assert.equal(weekKey(new Date(2026, 11, 27, 23).getTime()), '2026-12-21');
  assert.equal(weekKey(new Date(2026, 11, 20, 9).getTime()), '2026-12-14');
});

test('sums the last seven days and spots what changed', () => {
  const records = [
    note('a', 'm1', { createdAt: `${day(-2)}T10:00:00Z` }),
    note('b', 'm1', { createdAt: `${day(-3)}T10:00:00Z` }),
    note('c', 'm1'),
    note('d', 'm2', { understandingLevel: 30, nextReviewDate: day(-20), updatedAt: `${day(-40)}T10:00:00Z` }),
    note('e', 'm1', { nextReviewDate: day(2) }),
  ];
  const terms = [{ id: 't1', planetId: 'p1', term: 'x', definition: 'y', createdAt: `${day(-1)}T10:00:00Z`, updatedAt: '', nextReviewDate: day(2) }];
  const days = [
    { date: day(-1), items: 20, correct: 15, sessions: 2, seconds: 900 },
    { date: day(-3), items: 10, correct: 9, sessions: 1, seconds: 300 },
    { date: day(-9), items: 50, correct: 50, sessions: 3, seconds: 3000 },
  ];
  const graph = { concepts: [{ id: 'c1', name: '회귀', aliases: [], description: '', records: 1, terms: 0, mastery: 80, planetIds: ['p1'] }], links: [], about: [{ kind: 'record', id: 'a', concept: 'c1' }] };
  const r = buildWeeklyReport({ planets, records, terms, days, graph, now: NOW });
  assert.equal(r.from, day(-6));
  assert.equal(r.studyDays, 2);
  assert.equal(r.items, 30);
  assert.equal(r.accuracy, 80);
  assert.equal(r.minutes, 20);
  assert.equal(r.newNotes, 2);
  assert.equal(r.newTerms, 1);
  assert.equal(r.planets[0].name, '머신러닝');
  assert.equal(r.unmapped, 4);
  assert.deepEqual(r.cooling.map(m => m.name), ['분류']);
  assert.ok(r.fresh.some(m => m.name === '회귀'));
  assert.equal(r.moons, 3);
  assert.equal(r.settled, 2);
  assert.equal(r.reviewsAhead, 2);
  assert.equal(r.busiest.count, 2);
  assert.deepEqual(r.exams, [{ name: '중간고사', planet: '머신러닝', daysLeft: 5 }]);
  assert.equal(r.advice[0], '머신러닝 중간고사까지 5일 남았어요. 그 행성 복습을 먼저 챙기세요.');
  assert.ok(r.advice.some(a => a.includes('분류')));
  assert.equal(r.weak[0].title, 'd');
  assert.equal(r.quiet, false);
});

test('a quiet week says so', () => {
  const r = buildWeeklyReport({ planets, records: [], terms: [], days: [], graph: null, now: NOW });
  assert.equal(r.quiet, true);
  assert.equal(r.accuracy, null);
  assert.equal(r.busiest, null);
  assert.ok(r.advice.length >= 1);
});

test('training this week from the profile and capsules', () => {
  const achievements = {
    crewPoints: 20, voyages: 4, dockings: 2, alignments: 1,
    confidence: { sure: { n: 10, correct: 3 }, maybe: { n: 0, correct: 0 }, guess: { n: 0, correct: 0 } },
    badges: { _seeded: `${day(-30)}T00:00:00Z`, 'first-landing': `${day(-20)}T00:00:00Z`, 'city-1': `${day(-1)}T09:00:00`, 'voyage-1': `${day(-2)}T09:00:00` },
  };
  const capsules = [
    { id: 'c1', openedAt: `${day(-1)}T10:00:00`, rating: 'better' },
    { id: 'c2', openedAt: `${day(-3)}T10:00:00`, rating: 'same' },
    { id: 'c3', openedAt: null, rating: null },
    { id: 'c4', openedAt: `${day(-10)}T10:00:00`, rating: 'better' },
  ];
  const r = buildWeeklyReport({ planets, records: [], terms: [], days: [], graph: null, now: NOW, achievements, capsules });
  assert.deepEqual(r.training.medals, ['첫 집중 항해', '첫 도시']);
  assert.equal(r.training.capsulesOpened, 2);
  assert.equal(r.training.capsulesGrown, 1);
  assert.equal(r.training.robot, 'v1.0');
  assert.ok(r.training.calibration.bias < -0.15);
  assert.ok(r.advice.some(a => a.includes('확실하다고 고른')));
  assert.equal(buildWeeklyReport({ planets, records: [], terms: [], days: [], graph: null, now: NOW }).training, null);
});
