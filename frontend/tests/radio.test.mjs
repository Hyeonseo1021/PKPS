import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlaylist, introLines, MAX_NOTES, segmentLines, termLines, THINK_MS } from '../src/utils/radio.ts';

const planets = [{ id: 'p1', name: '머신러닝', moons: [{ id: 'm1' }] }, { id: 'p2', name: '영어', language: 'en', moons: [{ id: 'm2' }] }];
const note = (id, u, moonId = 'm1') => ({ id, title: `기록 ${id}`, moonId, understandingLevel: u });

test('due notes come least understood first, then due terms', () => {
  const items = buildPlaylist([note('a', 80), note('b', 20)], [{ id: 't', term: 'arrive', definition: '도착하다', planetId: 'p2' }], [], planets);
  assert.deepEqual(items.map(i => i.id), ['b', 'a', 't']);
  assert.equal(items[0].planet, '머신러닝');
  assert.equal(items[2].language, 'en');
});

test('with nothing due, the three least understood notes; never more than the cap', () => {
  const all = [note('a', 90), note('b', 10), note('c', 50), note('d', 30)];
  assert.deepEqual(buildPlaylist([], [], all, planets).map(i => i.id), ['b', 'd', 'c']);
  const many = Array.from({ length: 9 }, (_, i) => note(String(i), i));
  assert.equal(buildPlaylist(many, [], many, planets).length, MAX_NOTES);
  assert.deepEqual(buildPlaylist([], [], [], planets), []);
});

test('lines: a question leaves time to think, a term is read in its own voice', () => {
  const lines = segmentLines({ recordId: 'a', title: '규제', planet: '', moon: '', recap: ['하나.', '둘.'], question: '왜죠?', answer: '그래서요.' }, true);
  assert.deepEqual(lines.map(l => l.kind), ['host', 'recap', 'recap', 'question', 'answer']);
  assert.match(lines[0].text, /첫 번째 기록, 규제/);
  assert.equal(lines[3].pauseMs, THINK_MS);
  const t = termLines({ kind: 'term', id: 't', term: 'arrive', definition: '도착하다', language: 'en', planet: '영어' });
  assert.equal(t[2].lang, 'en-US');
  assert.equal(t[1].lang, 'ko-KR');
  assert.match(introLines([{ kind: 'record' }, { kind: 'term' }])[0].text, /기록 1개와 용어 1개/);
});
