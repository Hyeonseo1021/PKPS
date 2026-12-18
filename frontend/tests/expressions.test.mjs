import assert from 'node:assert/strict';
import test from 'node:test';
import { inGlossary, termDraftOf } from '../src/utils/expressions.ts';

const ex = (right, extra = {}) => ({ id: 'x', wrong: 'I am agree', right, note: '', source: 'call', date: '', topic: '', ...extra });

test('a correction already in the glossary is found however it is spaced or ended', () => {
  assert.equal(inGlossary(ex('I agree'), [{ term: ' i  agree. ' }]), true);
  assert.equal(inGlossary(ex('I agree'), [{ term: 'I disagree' }]), false);
});

test('card: natural expression on the front, what was said and why on the back', () => {
  assert.deepEqual(termDraftOf(ex('I agree')), { term: 'I agree', definition: '고친 표현 · 원래 쓴 말: I am agree', example: '' });
  assert.deepEqual(termDraftOf(ex('I agree with you', { note: 'agree는 동사' })), {
    term: 'I agree with you', definition: '고친 표현 · 원래 쓴 말: I am agree · agree는 동사', example: 'I agree with you',
  });
});
