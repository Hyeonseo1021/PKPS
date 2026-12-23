import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { MAX_PICK } from '../utils/noteTables';
import { useArmed } from '../utils/useArmed';

type Box = { top: number; left: number; width: number };

const cellOf = (node: Node | null, editor: HTMLElement | null): HTMLTableCellElement | null => {
  const el = node instanceof Element ? node : node?.parentElement ?? null;
  const cell = el?.closest('td, th') as HTMLTableCellElement | null;
  return cell && editor?.contains(cell) ? cell : null;
};

const putCaret = (cell: Element | null) => {
  if (!cell) return;
  const range = document.createRange();
  range.selectNodeContents(cell);
  range.collapse(true);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
};

const emptyCell = (tag: 'td' | 'th') => { const c = document.createElement(tag); c.innerHTML = '<br>'; return c; };

/** Column index of a cell, counting spans before it. */
const columnOf = (cell: HTMLTableCellElement) => {
  let col = 0;
  for (const c of Array.from(cell.parentElement?.children ?? [])) {
    if (c === cell) break;
    col += (c as HTMLTableCellElement).colSpan || 1;
  }
  return col;
};
/** The cell of a row that covers a column (or the last one). */
const cellAtColumn = (row: HTMLTableRowElement, col: number) => {
  let at = 0;
  for (const c of Array.from(row.cells)) {
    at += c.colSpan || 1;
    if (at > col) return c;
  }
  return row.cells[row.cells.length - 1] ?? null;
};

/** The size picker for a new table: hover a grid, click to insert. */
export function TablePicker({ onPick, onClose }: { onPick: (rows: number, cols: number) => void; onClose: () => void }) {
  const [hover, setHover] = useState({ rows: 3, cols: 3 });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="absolute left-0 top-full z-30 mt-2 rounded-xl border border-white/12 bg-[#0b0f1c] p-3 shadow-2xl" onMouseDown={e => e.preventDefault()}>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${MAX_PICK.cols}, 1.25rem)` }}>
        {Array.from({ length: MAX_PICK.rows * MAX_PICK.cols }, (_, i) => {
          const r = Math.floor(i / MAX_PICK.cols) + 1, c = (i % MAX_PICK.cols) + 1;
          const on = r <= hover.rows && c <= hover.cols;
          return (
            <button
              key={i} aria-label={`${r}행 ${c}열`}
              onMouseEnter={() => setHover({ rows: r, cols: c })}
              onClick={() => onPick(r, c)}
              className={`h-5 w-5 rounded-sm border ${on ? 'border-hologram-cyan/80 bg-hologram-cyan/25' : 'border-white/15 bg-white/[0.03]'}`}
            />
          );
        })}
      </div>
      <p className="mt-2 text-center text-xs text-white/60">{hover.rows}행 × {hover.cols}열 · 첫 줄은 머리글</p>
    </div>
  );
}

/** Tools for the table the caret is in: rows and columns in and out, the whole table out.
 *  Tab moves to the next cell (a new row at the end), Shift+Tab back.
 *  Sits inside the `relative` box that also holds the editor. */
export const NoteTableTools = ({ editorRef, disabled }: { editorRef: RefObject<HTMLDivElement | null>; disabled: boolean }) => {
  const layer = useRef<HTMLDivElement>(null);
  const cellRef = useRef<HTMLTableCellElement | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const { armed, press } = useArmed();

  // The table being edited gets room above it (CSS: table[data-editing]) for the tool bar, so the
  // bar never covers its first row or the line above. The mark is not saved (sanitizeHtml drops it).
  const editingTable = useRef<HTMLTableElement | null>(null);
  const place = useCallback((cell: HTMLTableCellElement | null) => {
    cellRef.current = cell;
    const host = layer.current?.parentElement;
    const table = cell?.closest('table') ?? null;
    if (editingTable.current && editingTable.current !== table) editingTable.current.removeAttribute('data-editing');
    editingTable.current = table;
    if (!cell || !table || !host) { setBox(null); return; }
    table.setAttribute('data-editing', '');
    const a = table.getBoundingClientRect();
    const b = host.getBoundingClientRect();
    setBox({ top: a.top - b.top, left: a.left - b.left, width: a.width });
  }, []);
  useEffect(() => () => editingTable.current?.removeAttribute('data-editing'), []);

  useEffect(() => {
    const onSelection = () => {
      const selection = window.getSelection();
      place(cellOf(selection?.anchorNode ?? null, editorRef.current));
    };
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, [editorRef, place]);

  const changed = useCallback((caretTo: Element | null) => {
    putCaret(caretTo);
    editorRef.current?.dispatchEvent(new Event('input', { bubbles: true }));
    window.requestAnimationFrame(() => place(cellOf(caretTo, editorRef.current)));
  }, [editorRef, place]);

  /** Changes the table the caret is in through the editor, so Ctrl+Z puts the old table back:
   *  a copy is changed, then swapped in for the table with insertHTML. `change` gets the copy and
   *  the copy of the caret's cell and returns the cell the caret should go to. */
  const apply = useCallback((change: (table: HTMLTableElement, cell: HTMLTableCellElement) => HTMLTableCellElement | null, from?: HTMLTableCellElement) => {
    const editor = editorRef.current;
    const cell = from ?? cellRef.current;
    const table = cell?.closest('table');
    if (!editor || !cell || !table) return;
    const rows = Array.from(table.rows);
    const at = [rows.indexOf(cell.parentElement as HTMLTableRowElement), Array.from((cell.parentElement as HTMLTableRowElement).cells).indexOf(cell)];
    const tableIndex = Array.from(editor.querySelectorAll('table')).indexOf(table);
    const copy = table.cloneNode(true) as HTMLTableElement;
    copy.removeAttribute('data-editing');
    const target = change(copy, copy.rows[at[0]].cells[at[1]]);
    const targetRow = target ? Array.from(copy.rows).indexOf(target.parentElement as HTMLTableRowElement) : 0;
    const targetCol = target ? Array.from((target.parentElement as HTMLTableRowElement).cells).indexOf(target) : 0;
    const range = document.createRange();
    range.selectNode(table);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.execCommand('insertHTML', false, copy.outerHTML);
    const fresh = editor.querySelectorAll('table')[tableIndex] ?? null;
    changed(fresh?.rows[targetRow]?.cells[Math.max(0, targetCol)] ?? fresh?.querySelector('th, td') ?? null);
  }, [changed, editorRef]);

  const removeTable = useCallback(() => {
    const table = cellRef.current?.closest('table');
    if (!table) return;
    // Through the editor too, so Ctrl+Z brings it back.
    const range = document.createRange();
    range.selectNode(table);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.execCommand('delete');
    cellRef.current = null;
    setBox(null);
    editorRef.current?.dispatchEvent(new Event('input', { bubbles: true }));
  }, [editorRef]);

  const addRow = useCallback((below: boolean, from?: HTMLTableCellElement) => {
    apply((table, cell) => {
      const row = cell.parentElement as HTMLTableRowElement;
      const count = Array.from(row.cells).reduce((n, c) => n + (c.colSpan || 1), 0);
      const fresh = document.createElement('tr');
      for (let i = 0; i < count; i++) fresh.appendChild(emptyCell('td'));
      // A new row next to the header row goes into the body.
      if (row.parentElement?.tagName === 'THEAD') {
        if (!below) return cell;
        const body = table.tBodies[0] ?? table.appendChild(document.createElement('tbody'));
        body.insertBefore(fresh, body.firstChild);
      } else {
        row.parentElement?.insertBefore(fresh, below ? row.nextSibling : row);
      }
      return fresh.cells[Math.min(columnOf(cell), fresh.cells.length - 1)];
    }, from);
  }, [apply]);

  const removeRow = useCallback(() => {
    const table = cellRef.current?.closest('table');
    if (!table) return;
    if (table.rows.length <= 1) { removeTable(); return; }
    apply((copy, cell) => {
      const row = cell.parentElement as HTMLTableRowElement;
      const next = (row.nextElementSibling ?? row.previousElementSibling) as HTMLTableRowElement | null;
      const col = columnOf(cell);
      row.remove();
      // An emptied header or body section goes too.
      for (const section of Array.from(copy.querySelectorAll('thead, tbody'))) if (section.children.length === 0) section.remove();
      const to = next && copy.contains(next) ? next : copy.rows[0];
      return to ? cellAtColumn(to, col) : null;
    });
  }, [apply, removeTable]);

  const addColumn = useCallback((right: boolean) => {
    apply((copy, cell) => {
      const col = columnOf(cell);
      let target: HTMLTableCellElement | null = null;
      for (const row of Array.from(copy.rows)) {
        const at = cellAtColumn(row, col);
        const fresh = emptyCell(row.parentElement?.tagName === 'THEAD' ? 'th' : 'td') as HTMLTableCellElement;
        if (at) row.insertBefore(fresh, right ? at.nextSibling : at); else row.appendChild(fresh);
        if (row === cell.parentElement) target = fresh;
      }
      return target;
    });
  }, [apply]);

  const removeColumn = useCallback(() => {
    const table = cellRef.current?.closest('table');
    if (!table) return;
    if (Math.max(...Array.from(table.rows).map(r => r.cells.length)) <= 1) { removeTable(); return; }
    apply((copy, cell) => {
      const col = columnOf(cell);
      const ownRow = cell.parentElement as HTMLTableRowElement;
      for (const row of Array.from(copy.rows)) {
        const at = cellAtColumn(row, col);
        if (!at) continue;
        if ((at.colSpan || 1) > 1) at.colSpan -= 1; else at.remove();
      }
      return cellAtColumn(ownRow, Math.max(0, col - 1));
    });
  }, [apply, removeTable]);

  // Tab / Shift+Tab between cells; Tab in the last cell adds a row.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || disabled) return;
      const cell = cellOf(window.getSelection()?.anchorNode ?? null, editor);
      const table = cell?.closest('table');
      if (!cell || !table) return;
      e.preventDefault();
      const cells = Array.from(table.querySelectorAll('th, td'));
      const at = cells.indexOf(cell);
      const next = cells[at + (e.shiftKey ? -1 : 1)];
      if (next) { putCaret(next); return; }
      if (!e.shiftKey) {
        const lastRow = table.rows[table.rows.length - 1];
        addRow(true, lastRow.cells[0] as HTMLTableCellElement);
      }
    };
    editor.addEventListener('keydown', onKey);
    return () => editor.removeEventListener('keydown', onKey);
  }, [editorRef, disabled, addRow]);

  const button = 'rounded-md px-2 py-1 text-xs text-white/80 hover:bg-white/[0.08] hover:text-white';
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0">
      {box && !disabled && (
        <div
          className="pointer-events-auto absolute z-20 flex items-center gap-0.5 whitespace-nowrap rounded-lg border border-white/12 bg-[#0b0f1c]/95 p-1 shadow-xl"
          style={{ top: box.top - 42, left: box.left }}
          onMouseDown={e => e.preventDefault()}
        >
          <span className="px-1.5 text-xs text-white/45">행</span>
          <button className={button} title="위에 행 추가" onClick={() => addRow(false)}>위에</button>
          <button className={button} title="아래에 행 추가 (마지막 칸에서 Tab)" onClick={() => addRow(true)}>아래에</button>
          <button className={button} title="이 행 지우기" onClick={removeRow}>빼기</button>
          <span className="mx-1 h-4 w-px bg-white/15" />
          <span className="px-1.5 text-xs text-white/45">열</span>
          <button className={button} title="왼쪽에 열 추가" onClick={() => addColumn(false)}>왼쪽</button>
          <button className={button} title="오른쪽에 열 추가" onClick={() => addColumn(true)}>오른쪽</button>
          <button className={button} title="이 열 지우기" onClick={removeColumn}>빼기</button>
          <span className="mx-1 h-4 w-px bg-white/15" />
          <button className={`${button} hover:text-rose-200`} title="표 전체 지우기" onClick={() => press('table', removeTable)}>{armed ? '한 번 더 누르면 지워요' : '표 지우기'}</button>
        </div>
      )}
    </div>
  );
};
