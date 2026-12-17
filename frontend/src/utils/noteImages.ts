/** Picture sizes in notes, kept as a class on the <img> (the note's HTML keeps classes). */
export type ImageSize = 's' | 'm' | 'l' | 'full';

export const IMAGE_SIZES: { size: ImageSize; label: string }[] = [
  { size: 's', label: '작게' },
  { size: 'm', label: '중간' },
  { size: 'l', label: '크게' },
  { size: 'full', label: '원래' },
];

const CLASS: Record<Exclude<ImageSize, 'full'>, string> = { s: 'img-s', m: 'img-m', l: 'img-l' };

export function imageSizeOf(className: string): ImageSize {
  const classes = className.split(/\s+/);
  for (const [size, name] of Object.entries(CLASS)) if (classes.includes(name)) return size as ImageSize;
  return 'full';
}

/** The class list with its size class swapped for `size`; other classes stay. */
export function withImageSize(className: string, size: ImageSize): string {
  const rest = className.split(/\s+/).filter(c => c && !Object.values(CLASS).includes(c));
  return (size === 'full' ? rest : [...rest, CLASS[size]]).join(' ');
}

/** Blank lines at the end of a note (left by clicking low on the page and not writing) are dropped. */
export function trimTrailingBlankLines(html: string): string {
  return html.replace(/(?:\s*<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>)+\s*$/i, '');
}
