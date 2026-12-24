import { useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { API_BASE } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const FILE_TYPES = ['.pdf', '.txt', '.md', '.markdown'];

type Source = 'file' | 'url' | 'text';
interface Card { title: string; summary: string; content: string }
interface Preview { kind: 'pdf' | 'file' | 'url' | 'text'; name: string; url?: string; cards: Card[]; sections: number; skipped: number; truncated: boolean }

const TABS: { id: Source; label: string }[] = [
  { id: 'file', label: '파일' }, { id: 'url', label: '웹 주소' }, { id: 'text', label: '글 붙여넣기' },
];

/** Notes from outside material: a PDF, a text file, a web page or pasted text.
 *  The AI's cards are shown first; only the ones kept (titles editable) are saved. */
/** `onImported` gets the saved notes when the learner asked to pull glossary terms from them. */
export const ImportModal = ({ moonId, onClose, onImported }: { moonId: string; onClose: () => void; onImported?: (recordIds: string[]) => void }) => {
  const profileId = useAppStore(s => s.profileId);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const [source, setSource] = useState<Source>('file');
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [textName, setTextName] = useState('');
  const [busy, setBusy] = useState<'' | 'reading' | 'saving'>('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [cards, setCards] = useState<(Card & { keep: boolean })[]>([]);
  const [withTerms, setWithTerms] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null);

  const pickFile = (picked: File | undefined) => {
    if (!picked) return;
    if (!FILE_TYPES.some(type => picked.name.toLowerCase().endsWith(type))) {
      setFile(null);
      setError('PDF, TXT, MD 파일만 가져올 수 있어요.');
    } else if (picked.size > MAX_UPLOAD_BYTES) {
      setFile(null);
      setError('파일은 10MB 이하만 가져올 수 있어요.');
    } else {
      setFile(picked);
      setError('');
    }
  };

  const ready = source === 'file' ? Boolean(file) : source === 'url' ? /^https?:\/\/\S+$/i.test(url.trim()) : text.trim().length >= 30;

  const makeCards = async () => {
    if (!ready || busy) return;
    setBusy('reading');
    setError('');
    try {
      let res: Response;
      if (source === 'file' && file) {
        const form = new FormData();
        form.append('file', file);
        res = await fetch(`${API_BASE}/import/preview_file`, { method: 'POST', body: form });
      } else {
        const body = source === 'url' ? { kind: 'url', url: url.trim() } : { kind: 'text', text, name: textName.trim() };
        res = await fetch(`${API_BASE}/import/preview`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
      }
      const result = await readApiResponse<Preview>(res, '카드를 만들지 못했습니다.');
      setPreview(result);
      setCards(result.cards.map(card => ({ ...card, keep: true })));
    } catch (cause) {
      setError(requestErrorMessage(cause, '카드를 만들지 못했습니다. 백엔드와 AI 서버 연결을 확인해 주세요.'));
    } finally {
      setBusy('');
    }
  };

  const kept = cards.filter(card => card.keep && card.title.trim());
  const save = async () => {
    if (!preview || kept.length === 0 || busy) return;
    if (!profileId) { setError('프로필을 선택한 뒤 다시 시도해 주세요.'); return; }
    setBusy('saving');
    setError('');
    try {
      const res = await fetch(`${API_BASE}/import/save/${moonId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
        body: JSON.stringify({
          kind: preview.kind,
          name: preview.url ?? preview.name,
          cards: kept.map(({ title, summary, content }) => ({ title: title.trim(), summary, content })),
        }),
      });
      const saved = await readApiResponse<{ id: string }[]>(res, '카드를 저장하지 못했습니다.');
      await fetchRecords();
      onClose();
      if (withTerms && onImported && saved.length > 0) onImported(saved.map(record => record.id));
    } catch (cause) {
      setError(requestErrorMessage(cause, '카드를 저장하지 못했습니다. 백엔드 연결을 확인해 주세요.'));
      setBusy('');
    }
  };

  const update = (index: number, change: Partial<Card & { keep: boolean }>) =>
    setCards(list => list.map((card, i) => (i === index ? { ...card, ...change } : card)));
  const close = () => { if (!busy) onClose(); };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/75 backdrop-blur-sm pointer-events-auto" onMouseDown={close}>
      <div
        role="dialog"
        aria-labelledby="import-title"
        onMouseDown={event => event.stopPropagation()}
        className="flex max-h-[88vh] w-[760px] max-w-[92vw] flex-col rounded-3xl border border-white/10 bg-[#070b16]/95 p-8 text-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="import-title" className="text-xl">자료에서 기록 만들기</h2>
            <p className="mt-1 text-sm text-white/70">
              {preview ? '저장할 카드를 고르고, 제목은 고쳐도 돼요.' : 'AI가 핵심을 카드로 나눠요. 저장하기 전에 먼저 보여 드려요.'}
            </p>
          </div>
          <button type="button" onClick={close} aria-label="닫기" className="h-8 w-8 shrink-0 rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white">✕</button>
        </div>

        {!preview ? (
          <>
            <div role="tablist" className="mt-6 flex gap-1 rounded-xl bg-white/[0.04] p-1">
              {TABS.map(tab => (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={source === tab.id}
                  onClick={() => { setSource(tab.id); setError(''); }}
                  disabled={Boolean(busy)}
                  className={`flex-1 rounded-lg py-2 text-sm transition-colors ${source === tab.id ? 'bg-white/[0.1] text-white' : 'text-white/70 hover:text-white'}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="mt-5">
              {source === 'file' && (
                <div
                  onClick={() => fileInput.current?.click()}
                  onDragOver={event => event.preventDefault()}
                  onDrop={event => { event.preventDefault(); pickFile(event.dataTransfer.files[0]); }}
                  className="flex h-48 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-white/15 transition-colors hover:border-hologram-cyan/50 hover:bg-hologram-cyan/[0.04]"
                >
                  <input ref={fileInput} type="file" accept={FILE_TYPES.join(',')} className="hidden" onChange={event => pickFile(event.target.files?.[0])} />
                  {file ? (
                    <>
                      <p className="text-hologram-cyan">{file.name}</p>
                      <p className="mt-1 text-sm text-white/60">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                    </>
                  ) : (
                    <>
                      <p className="text-white/85">파일을 끌어다 놓거나 눌러서 고르세요</p>
                      <p className="mt-1 text-sm text-white/60">PDF(논문·강의 자료), TXT, MD · 10MB까지</p>
                    </>
                  )}
                </div>
              )}
              {source === 'url' && (
                <>
                  <input
                    type="url"
                    value={url}
                    onChange={event => setUrl(event.target.value)}
                    onKeyDown={event => { if (event.key === 'Enter') void makeCards(); }}
                    placeholder="https://..."
                    className="w-full rounded-xl border border-white/15 bg-transparent px-4 py-3 text-white placeholder:text-white/45 focus:border-hologram-cyan/60 focus:outline-none"
                  />
                  <p className="mt-2 text-sm text-white/60">블로그·위키·문서 페이지의 본문을 읽어요. 로그인이 필요한 페이지는 안 돼요.</p>
                </>
              )}
              {source === 'text' && (
                <>
                  <input
                    value={textName}
                    onChange={event => setTextName(event.target.value)}
                    placeholder="출처나 제목 (선택)"
                    className="w-full rounded-xl border border-white/15 bg-transparent px-4 py-2.5 text-sm text-white placeholder:text-white/45 focus:border-hologram-cyan/60 focus:outline-none"
                  />
                  <textarea
                    value={text}
                    onChange={event => setText(event.target.value)}
                    placeholder="강의 노트, 책 내용 정리 등을 붙여 넣으세요"
                    className="custom-scrollbar mt-2 h-48 w-full resize-none rounded-xl border border-white/15 bg-transparent px-4 py-3 text-sm leading-6 text-white placeholder:text-white/45 focus:border-hologram-cyan/60 focus:outline-none"
                  />
                </>
              )}
            </div>
          </>
        ) : (
          <div className="custom-scrollbar mt-6 flex-1 overflow-y-auto pr-1">
            <p className="text-sm text-white/72">
              {preview.name || preview.url || '붙여 넣은 글'} · 카드 {cards.length}개
              {preview.skipped > 0 && ` · ${preview.sections}부분 중 ${preview.skipped}부분은 AI가 정리하지 못했어요`}
              {preview.truncated && ' · 자료가 길어서 앞부분만 썼어요'}
            </p>
            <ul className="mt-3 flex flex-col gap-2">
              {cards.map((card, index) => (
                <li key={index} className={`rounded-2xl border p-4 transition-colors ${card.keep ? 'border-white/15' : 'border-white/[0.06] opacity-50'}`}>
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={card.keep}
                      onChange={event => update(index, { keep: event.target.checked })}
                      aria-label={`${card.title} 저장`}
                      className="mt-2 h-4 w-4 shrink-0 accent-[var(--accent)]"
                    />
                    <div className="min-w-0 flex-1">
                      <input
                        value={card.title}
                        onChange={event => update(index, { title: event.target.value })}
                        className="w-full rounded-lg border border-transparent bg-transparent px-2 py-1 text-white hover:border-white/10 focus:border-hologram-cyan/50 focus:outline-none"
                      />
                      {card.summary && <p className="mt-1 px-2 text-sm text-white/72">{card.summary}</p>}
                      <details className="mt-1 px-2">
                        <summary className="cursor-pointer text-xs text-white/60 hover:text-white/85">본문 보기</summary>
                        <p className="mt-2 whitespace-pre-line text-sm leading-6 text-white/85">{card.content}</p>
                      </details>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && <p role="alert" className="mt-4 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}

        <div className="mt-6 flex items-center justify-end gap-2">
          {busy === 'reading' && <p className="mr-auto text-sm text-white/70">AI가 카드를 만드는 중… 긴 자료는 1분쯤 걸려요</p>}
          {preview ? (
            <>
              {onImported && (
                <label className="mr-auto flex cursor-pointer items-center gap-2 text-sm text-white/78">
                  <input type="checkbox" checked={withTerms} onChange={event => setWithTerms(event.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
                  저장한 뒤 용어도 뽑기
                </label>
              )}
              <button onClick={() => { setPreview(null); setCards([]); setError(''); }} disabled={Boolean(busy)} className="rounded-xl px-4 py-2.5 text-sm text-white/78 transition-colors hover:text-white disabled:opacity-40">다시 고르기</button>
              <button onClick={() => void save()} disabled={Boolean(busy) || kept.length === 0} className="rounded-xl bg-hologram-cyan px-6 py-2.5 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-40">
                {busy === 'saving' ? '저장 중…' : `${kept.length}개 저장`}
              </button>
            </>
          ) : (
            <button onClick={() => void makeCards()} disabled={!ready || Boolean(busy)} className="rounded-xl bg-hologram-cyan px-6 py-2.5 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-40">
              {busy === 'reading' ? '만드는 중…' : '카드 만들기'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
