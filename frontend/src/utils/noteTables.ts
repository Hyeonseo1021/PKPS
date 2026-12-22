// Tables in notes: the HTML a new table starts as, and tables as plain text for the parts of the
// app that read notes as text (blanks, previews). Pure, so it can be tested.

export const MAX_PICK = { rows: 8, cols: 8 };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A new table: the first row is a header row, every cell ready to type in. A paragraph follows
 *  so writing can go on below it. */
export function tableHtml(rows: number, cols: number, header = true): string {
  const r = Math.max(1, Math.min(MAX_PICK.rows, Math.floor(rows)));
  const c = Math.max(1, Math.min(MAX_PICK.cols, Math.floor(cols)));
  const cells = (tag: 'th' | 'td') => Array.from({ length: c }, () => `<${tag}><br></${tag}>`).join('');
  const head = header ? `<thead><tr>${cells('th')}</tr></thead>` : '';
  const bodyRows = Array.from({ length: header ? Math.max(1, r - 1) : r }, () => `<tr>${cells('td')}</tr>`).join('');
  return `<table>${head}<tbody>${bodyRows}</tbody></table><p><br></p>`;
}

/** Table rows as "a | b" lines, so text read out of a note keeps the cells apart. */
export function tableRowsAsText(html: string): string {
  return html
    .replace(/<\/t[hd]>\s*(?=<t[hd]\b)/gi, ' | ')
    .replace(/<\/tr>/gi, '\n');
}

export { esc as escapeCell };
