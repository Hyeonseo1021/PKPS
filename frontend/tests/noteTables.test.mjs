import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tableHtml, tableRowsAsText } from '../src/utils/noteTables.ts';
import { htmlToText } from '../src/utils/cloze.ts';

test('a new table has a header row and the asked size', () => {
  const html = tableHtml(3, 2);
  assert.equal((html.match(/<th>/g) || []).length, 2);
  assert.equal((html.match(/<tr>/g) || []).length, 3);
  assert.match(html, /<\/table><p><br><\/p>$/);
  assert.equal((tableHtml(1, 3).match(/<tr>/g) || []).length, 2);
  assert.equal((tableHtml(2, 2, false).match(/<th>/g) || []).length, 0);
  assert.equal((tableHtml(99, 99).match(/<tr>/g) || []).length, 8);
});

test('cells stay apart as text', () => {
  const html = '<p>표</p><table><thead><tr><th>개념</th><th>뜻</th></tr></thead><tbody><tr><td>L1</td> <td>희소</td></tr></tbody></table>';
  assert.equal(tableRowsAsText(html).replace(/<[^>]+>/g, ''), '표개념 | 뜻\nL1 | 희소\n');
  assert.match(htmlToText(html), /개념 \| 뜻\nL1 \| 희소/);
});
