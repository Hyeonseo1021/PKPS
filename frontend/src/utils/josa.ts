/** A word with the right Korean particle: josa('저항', '은/는') -> '저항은'. */
export function josa(word: string, pair: '은/는' | '이/가' | '을/를'): string {
  const [closed, open] = pair.split('/');
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  // Not a Hangul syllable (CPI, H2O): the ending can't be told, so show both.
  if (code < 0 || code > 11171) return `${word}${closed}(${open})`;
  return word + (code % 28 ? closed : open);
}
