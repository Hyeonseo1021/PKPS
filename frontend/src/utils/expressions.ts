import type { TermDraft } from '../store/appStore';

/** One "awkward → natural" correction from an alien call or a presentation review. */
export interface Expression {
  id: string;
  wrong: string;
  right: string;
  note: string;
  source: 'call' | 'talk';
  date: string;
  topic: string;
}

const norm = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?。！？]+$/, '');

/** Already a glossary card on this planet (same natural expression)? */
export const inGlossary = (expression: Pick<Expression, 'right'>, terms: { term: string }[]) =>
  terms.some(t => norm(t.term) === norm(expression.right));

/** The glossary card for a correction: front the natural expression, back what was said before.
 *  A whole sentence also becomes the example, so it comes up in shadowing practice. */
export const termDraftOf = (expression: Expression): TermDraft => ({
  term: expression.right,
  definition: [`고친 표현 · 원래 쓴 말: ${expression.wrong}`, expression.note].filter(Boolean).join(' · '),
  example: expression.right.trim().split(/\s+/).length >= 3 ? expression.right : '',
});
