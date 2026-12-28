import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { IMAGE_SIZES, imageSizeOf, withImageSize, type ImageSize } from '../utils/noteImages';

type Box = { top: number; left: number; width: number; height: number };

/** Click a picture (sketch) in the note being written to pick it: then it can be made
 *  smaller or larger, opened again on the drawing pad, or deleted (also with Delete / Backspace).
 *  Esc or a click elsewhere lets go.
 *  Sits inside a `relative` box that also holds the editor. */
export const NoteImageTools = ({ editorRef, disabled, onRedraw }: {
  editorRef: RefObject<HTMLDivElement | null>;
  disabled: boolean;
  onRedraw?: (img: HTMLImageElement) => void;
}) => {
  const layer = useRef<HTMLDivElement>(null);
  const pickedRef = useRef<HTMLImageElement | null>(null);
  const [picked, setPicked] = useState<HTMLImageElement | null>(null);
  const [box, setBox] = useState<Box | null>(null);

  const pick = useCallback((img: HTMLImageElement | null) => {
    pickedRef.current = img;
    setPicked(img);
    const host = layer.current?.parentElement;
    if (!img || !host) { setBox(null); return; }
    const a = img.getBoundingClientRect();
    const b = host.getBoundingClientRect();
    setBox({ top: a.top - b.top, left: a.left - b.left, width: a.width, height: a.height });
  }, []);

  const remove = useCallback(() => {
    const img = pickedRef.current;
    const editor = editorRef.current;
    if (!img || !editor) return;
    // Deleted through the editor so Ctrl+Z brings it back.
    editor.focus();
    const range = document.createRange();
    range.selectNode(img);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.execCommand('delete');
    pick(null);
  }, [editorRef, pick]);

  const resize = (size: ImageSize) => {
    const img = pickedRef.current;
    if (!img) return;
    img.className = withImageSize(img.className, size);
    requestAnimationFrame(() => pick(img));
  };

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const onClick = (e: MouseEvent) => {
      pick(!disabled && e.target instanceof HTMLImageElement ? e.target : null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!pickedRef.current) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); return; }
      pick(null);
    };
    const onResize = () => { if (pickedRef.current) pick(pickedRef.current); };
    editor.addEventListener('click', onClick);
    editor.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      editor.removeEventListener('click', onClick);
      editor.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [editorRef, disabled, pick, remove]);

  const show = Boolean(picked && box && picked.isConnected && !disabled);
  const current = picked ? imageSizeOf(picked.className) : 'full';
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0">
      {show && box && (
        <>
          <div className="absolute rounded-md ring-2 ring-[var(--accent-2)]" style={{ top: box.top - 3, left: box.left - 3, width: box.width + 6, height: box.height + 6 }} />
          <div
            className="pointer-events-auto absolute flex items-center gap-1 rounded-lg border border-white/15 bg-panel p-1 text-sm shadow-lg"
            style={{ top: Math.max(box.top - 46, 0), left: box.left }}
          >
            {IMAGE_SIZES.map(s => (
              <button
                key={s.size}
                onMouseDown={e => { e.preventDefault(); resize(s.size); }}
                className={`rounded-md px-2.5 py-1 ${current === s.size ? 'bg-white/15 text-white' : 'text-white/70 hover:bg-white/[0.1] hover:text-white'}`}
              >
                {s.label}
              </button>
            ))}
            <span className="mx-1 h-4 w-px bg-white/15" />
            {onRedraw && (
              <button
                onMouseDown={e => { e.preventDefault(); const img = pickedRef.current; pick(null); if (img) onRedraw(img); }}
                className="rounded-md px-2.5 py-1 text-white/70 hover:bg-white/[0.1] hover:text-white"
              >
                고쳐 그리기
              </button>
            )}
            <button onMouseDown={e => { e.preventDefault(); remove(); }} className="rounded-md px-2.5 py-1 text-danger hover:bg-danger/15">삭제</button>
          </div>
        </>
      )}
    </div>
  );
};
