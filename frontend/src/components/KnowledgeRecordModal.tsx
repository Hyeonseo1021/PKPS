import { useEffect, useState, useRef } from 'react';
import { useAppStore } from '../store/appStore';
import { AddSubjectModal } from './AddSubjectModal';
import { ConfirmModal } from './ConfirmModal';
import { ImportModal } from './ImportModal';
import { TermExtractModal } from './TermExtractModal';
import { sanitizeHtml } from '../utils/sanitizeHtml';
import { API_BASE, API_ORIGIN, assetsForDisplay, assetsForStorage } from '../utils/api';
import { getReviewDueType } from '../utils/reviewSchedule';
import { MEMO_SOURCE, isMemo, memoTitle } from '../utils/records';
import { simIdOf } from '../utils/sim';
import { ApiRequestError, readApiResponse, requestErrorMessage } from '../utils/apiError';
import { RelatedRecords } from './RelatedRecords';
import { ConceptChips } from './ConceptChips';
import { NoteImageTools } from './NoteImageTools';
import { DrawingPad } from './DrawingPad';
import { SupplyBox } from './SupplyBox';
import { MoonGrowthLine } from './MoonGrowthLine';
import { NoteTableTools, TablePicker } from './NoteTableTools';
import { tableHtml } from '../utils/noteTables';
import { trimTrailingBlankLines } from '../utils/noteImages';
import { PastSessions } from './PastSessions';
import { EMPTY_DRAFT, draftChanged, type DraftFields } from '../utils/recordDraft';
import type { RecordTarget } from '../store/appStore';

const understandingLabel = (level: number) =>
  level < 30 ? '막 배운 단계' : level < 60 ? '대략 설명할 수 있음' : level < 85 ? '거의 익힘' : '완전히 내 것';

const relativeDate = (iso: string) => {
  const then = new Date(iso);
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(then).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return '오늘';
  if (days === 1) return '어제';
  if (days < 7) return `${days}일 전`;
  return then.toLocaleDateString();
};

/** Plain-text start of a record's HTML body, for previews. */
const previewText = (html: string) => {
  const text = new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';
  return text.replace(/\s+/g, ' ').trim().slice(0, 140);
};

export const KnowledgeRecordModal = () => {
  const selectedMoonId = useAppStore(s => s.selectedMoonId);
  const setSelectedMoonId = useAppStore(s => s.setSelectedMoonId);
  const planets = useAppStore(s => s.planets);
  const allRecords = useAppStore(s => s.knowledgeRecords) || [];
  const addKnowledgeRecord = useAppStore(s => s.addKnowledgeRecord);
  const updateKnowledgeRecord = useAppStore(s => s.updateKnowledgeRecord);
  const deleteKnowledgeRecord = useAppStore(s => s.deleteKnowledgeRecord);
  const updateMoon = useAppStore(s => s.updateMoon);
  const deleteMoon = useAppStore(s => s.deleteMoon);
  const openPractice = useAppStore(s => s.openPractice);
  const openTalk = useAppStore(s => s.openTalk);
  const openCrew = useAppStore(s => s.openCrew);
  const openDocking = useAppStore(s => s.openDocking);
  const openSim = useAppStore(s => s.openSim);
  const setCapsuleBuryFor = useAppStore(s => s.setCapsuleBuryFor);
  const setCapsuleVaultOpen = useAppStore(s => s.setCapsuleVaultOpen);
  const capsuleCount = useAppStore(s => s.capsules.length);
  const [extractingFor, setExtractingFor] = useState<string[] | null>(null);

  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  // Tables: the size is picked in a small grid; the caret's place is kept while picking.
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const tableRange = useRef<Range | null>(null);
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  // Opening a record from search or "related records" selects it here once.
  const recordRequest = useAppStore(s => s.recordRequest);
  const [handledRequest, setHandledRequest] = useState(0);
  if (recordRequest && recordRequest.nonce !== handledRequest) {
    setHandledRequest(recordRequest.nonce);
    setSelectedRecordId(recordRequest.id);
    setIsAddingNew(false);
    setIsEditing(false);
  }

  const [showEditMoon, setShowEditMoon] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showRecordDeleteConfirm, setShowRecordDeleteConfirm] = useState(false);
  const [showDrawingPad, setShowDrawingPad] = useState(false);
  // The sketch being drawn on again ("고쳐 그리기"); null for a new one.
  const [redrawing, setRedrawing] = useState<HTMLImageElement | null>(null);
  const [isIngestModalOpen, setIsIngestModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [operationError, setOperationError] = useState('');
  const [isMutating, setIsMutating] = useState(false);
  const mutationInFlight = useRef(false);
  const moonDeleteInFlight = useRef(false);

  // Form State
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [understandingLevel, setUnderstandingLevel] = useState(50);
  const [quickNote, setQuickNote] = useState('');
  const [now] = useState(Date.now);

  const editorRef = useRef<HTMLDivElement>(null);
  // Where the caret was when the sketch pad opened, so the image lands there.
  const sketchRange = useRef<Range | null>(null);

  // Opening another record (search, related records, the list) while writing asks first,
  // unless nothing changed since writing started.
  const initialDraft = useRef<DraftFields>(EMPTY_DRAFT);
  const setRecordDraftOpen = useAppStore(s => s.setRecordDraftOpen);
  const pendingRecordOpen = useAppStore(s => s.pendingRecordOpen);
  // The same question for moves inside the notebook (new entry, back to the list or the planet).
  const [pendingLeave, setPendingLeave] = useState<{ run: () => void } | null>(null);
  const setPendingRecordOpen = useAppStore(s => s.setPendingRecordOpen);
  const openRecordInStore = useAppStore(s => s.openRecord);
  const draftOpen = Boolean(selectedMoonId) && (isAddingNew || isEditing);
  useEffect(() => { setRecordDraftOpen(draftOpen); }, [draftOpen, setRecordDraftOpen]);
  useEffect(() => () => setRecordDraftOpen(false), [setRecordDraftOpen]);

  const currentDraft = (): DraftFields => ({
    title, summary, tags, understandingLevel,
    content: assetsForStorage(trimTrailingBlankLines(sanitizeHtml(editorRef.current?.innerHTML || ''))),
  });
  const hasUnsavedChanges = () => draftChanged(currentDraft(), initialDraft.current);
  const leaveDraftAndOpen = (target: RecordTarget) => {
    setPendingRecordOpen(null);
    setIsAddingNew(false);
    setIsEditing(false);
    setRecordDraftOpen(false);
    openRecordInStore(target, { force: true });
  };
  // Closing or reloading the window with unsaved writing asks first (Electron shows the dialog).
  const unsavedCheck = useRef<() => boolean>(() => false);
  useEffect(() => { unsavedCheck.current = () => draftOpen && hasUnsavedChanges(); });
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!unsavedCheck.current()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);
  useEffect(() => {
    if (pendingRecordOpen && !mutationInFlight.current && !hasUnsavedChanges()) leaveDraftAndOpen(pendingRecordOpen);
    // Only a new request needs checking; the draft is read from the editor at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingRecordOpen]);

  // Another topic starts clean: its list is not filtered by the last one's search or tag.
  const [filtersFor, setFiltersFor] = useState(selectedMoonId);
  if (filtersFor !== selectedMoonId) {
    setFiltersFor(selectedMoonId);
    setSearchQuery('');
    setActiveTag(null);
    setQuickNote('');
  }

  if (!selectedMoonId) return null;

  let currentMoon = null;
  let parentPlanet = null;
  for (const p of planets) {
    const m = p.moons.find(moon => moon.id === selectedMoonId);
    if (m) {
      currentMoon = m;
      parentPlanet = p;
      break;
    }
  }

  if (!currentMoon) return null;

  const moonRecords = allRecords.filter(r => r.moonId === selectedMoonId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const selectedRecord = moonRecords.find(r => r.id === selectedRecordId);

  const noteRecords = moonRecords.filter(r => !isMemo(r));
  const memoCount = moonRecords.length - noteRecords.length;
  const avgUnderstanding = noteRecords.length > 0
    ? Math.round(noteRecords.reduce((sum, r) => sum + r.understandingLevel, 0) / noteRecords.length)
    : 0;
  const dueCount = moonRecords.filter(record => getReviewDueType(record, now) !== null).length;
  const availableTags = [...new Set(moonRecords.flatMap(record => record.tags))].sort();
  const visibleRecords = moonRecords.filter(record => {
    const query = searchQuery.trim().toLowerCase();
    const matchesQuery = !query || [record.title, record.summary, record.content, ...record.tags]
      .join(' ')
      .toLowerCase()
      .includes(query);
    return matchesQuery && (!activeTag || record.tags.includes(activeTag));
  });

  const startNewEntry = () => guardLeave(beginNewEntry);
  const beginNewEntry = () => {
    setOperationError('');
    setSelectedRecordId(null);
    setIsAddingNew(true);
    setIsEditing(false);
    setTitle('');
    setSummary('');
    setTags([]);
    setUnderstandingLevel(50);
    initialDraft.current = EMPTY_DRAFT;
    if (editorRef.current) editorRef.current.innerHTML = '';
  };

  const startEdit = () => {
    if (mutationInFlight.current) return;
    setOperationError('');
    if (selectedRecord) {
      setTitle(selectedRecord.title);
      setSummary(selectedRecord.summary);
      setTags(selectedRecord.tags);
      setUnderstandingLevel(selectedRecord.understandingLevel);
      const start = {
        title: selectedRecord.title, summary: selectedRecord.summary, tags: selectedRecord.tags,
        understandingLevel: selectedRecord.understandingLevel, content: selectedRecord.content,
      };
      initialDraft.current = start;
      setIsEditing(true);
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerHTML = sanitizeHtml(assetsForDisplay(selectedRecord.content));
          // Compare later edits with the editor's own form of the content, not the stored HTML.
          initialDraft.current = { ...start, content: assetsForStorage(trimTrailingBlankLines(sanitizeHtml(editorRef.current.innerHTML))) };
          editorRef.current.focus();
        }
      }, 0);
    }
  };

  const runMutation = async (operation: () => Promise<void>, onSuccess: () => void, fallback: string) => {
    if (mutationInFlight.current) return;
    mutationInFlight.current = true;
    setIsMutating(true);
    setOperationError('');
    try {
      await operation();
      onSuccess();
    } catch (cause) {
      setOperationError(requestErrorMessage(cause, fallback));
    } finally {
      mutationInFlight.current = false;
      setIsMutating(false);
    }
  };

  /** `after` runs once the save succeeds (or right away when there is nothing to save). */
  const handleSave = (after?: () => void) => {
    const content = assetsForStorage(trimTrailingBlankLines(sanitizeHtml(editorRef.current?.innerHTML || '')));
    if (!title.trim() && !content.trim()) { after?.(); return; }

    if (isEditing && selectedRecordId) {
      void runMutation(() => updateKnowledgeRecord(selectedRecordId, {
        title: title || new Date().toLocaleDateString() + ' 의 기록',
        summary,
        content,
        tags,
        understandingLevel,
      }), () => { setIsEditing(false); after?.(); }, '기록을 수정하지 못했습니다. 백엔드 연결을 확인해 주세요.');
    } else {
      void runMutation(() => addKnowledgeRecord({
        moonId: selectedMoonId,
        title: title || new Date().toLocaleDateString() + ' 의 기록',
        summary,
        content,
        tags,
        understandingLevel
      }), () => {
        setIsAddingNew(false);
        setSelectedRecordId(null);
        after?.();
      }, '기록을 저장하지 못했습니다. 백엔드 연결을 확인해 주세요.');
    }
  };

  const handleDelete = () => {
    if (selectedRecordId) {
      void runMutation(() => deleteKnowledgeRecord(selectedRecordId), () => {
        setIsAddingNew(false);
        setSelectedRecordId(null);
      }, '기록을 삭제하지 못했습니다. 백엔드 연결을 확인해 주세요.');
    }
  };

  const handleDeleteMoon = async () => {
    if (moonDeleteInFlight.current) return;
    if (!parentPlanet) throw new ApiRequestError('행성을 찾을 수 없습니다. 다시 시도해 주세요.');
    moonDeleteInFlight.current = true;
    setIsMutating(true);
    setOperationError('');
    try {
      await deleteMoon(parentPlanet.id, currentMoon.id);
      setSelectedMoonId(null);
      setShowDeleteConfirm(false);
    } finally {
      moonDeleteInFlight.current = false;
      setIsMutating(false);
    }
  };

  const addTag = () => {
    if (mutationInFlight.current) return;
    if (tagInput.trim() && !tags.includes(tagInput.trim())) {
      setTags([...tags, tagInput.trim()]);
    }
    setTagInput('');
  };

  const removeTag = (tagToRemove: string) => {
    if (mutationInFlight.current) return;
    setTags(tags.filter(t => t !== tagToRemove));
  };

  const execCommand = (command: string, value: string | undefined = undefined) => {
    if (mutationInFlight.current) return;
    document.execCommand(command, false, value);
    editorRef.current?.focus();
  };

  const openTablePicker = () => {
    const selection = window.getSelection();
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    tableRange.current = range && editorRef.current?.contains(range.commonAncestorContainer) ? range.cloneRange() : null;
    setTablePickerOpen(open => !open);
  };
  const insertTable = (rows: number, cols: number) => {
    setTablePickerOpen(false);
    const editor = editorRef.current;
    if (!editor || mutationInFlight.current) return;
    editor.focus();
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      if (tableRange.current && !tableRange.current.commonAncestorContainer.parentElement?.closest('table')) {
        selection.addRange(tableRange.current);
      } else {
        const end = document.createRange();
        end.selectNodeContents(editor);
        end.collapse(false);
        selection.addRange(end);
      }
    }
    // Through the editor, so Ctrl+Z takes it out again.
    document.execCommand('insertHTML', false, tableHtml(rows, cols));
    // The caret ends up below the new table: move it into the first cell.
    const anchor = window.getSelection()?.anchorNode ?? null;
    const block = (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest('p, div, h2, h3, li, blockquote');
    let table = block?.previousElementSibling ?? null;
    if (!(table instanceof HTMLTableElement)) table = Array.from(editor.querySelectorAll('table')).pop() ?? null;
    const first = table?.querySelector('th, td');
    if (first) {
      const range = document.createRange();
      range.selectNodeContents(first);
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
  };

  const openSketchPad = () => {
    const selection = window.getSelection();
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    sketchRange.current = range && editorRef.current?.contains(range.commonAncestorContainer) ? range.cloneRange() : null;
    setShowDrawingPad(true);
  };

  const redrawSketch = (img: HTMLImageElement) => {
    if (mutationInFlight.current) return;
    setRedrawing(img);
    setShowDrawingPad(true);
  };
  const closeDrawingPad = () => { setShowDrawingPad(false); setRedrawing(null); };

  // Sketches are uploaded as image files; the note only keeps the image address.
  const insertSketch = async (dataUrl: string) => {
    const target = redrawing;
    closeDrawingPad();
    try {
      const blob = await (await fetch(dataUrl)).blob();
      const form = new FormData();
      form.append('image', blob, 'sketch.png');
      const res = await fetch(`${API_BASE}/assets/`, { method: 'POST', body: form });
      const { url } = await readApiResponse<{ url: string }>(res, '스케치를 저장하지 못했습니다.');
      const editor = editorRef.current;
      if (!editor) return;
      const address = url.startsWith('/') ? `${API_ORIGIN}${url}` : url;
      if (target) {
        // Same place and size in the note; the old file goes when the note is saved.
        if (target.isConnected && editor.contains(target)) target.src = address;
        else setOperationError('고친 그림을 넣을 자리를 찾지 못했어요. 그림이 기록에서 지워졌는지 확인해 주세요.');
        return;
      }
      editor.focus();
      const selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges();
        if (sketchRange.current) {
          selection.addRange(sketchRange.current);
        } else {
          const end = document.createRange();
          end.selectNodeContents(editor);
          end.collapse(false);
          selection.addRange(end);
        }
      }
      document.execCommand('insertImage', false, address);
    } catch (cause) {
      setOperationError(requestErrorMessage(cause, '스케치를 저장하지 못했습니다. 백엔드 연결을 확인해 주세요.'));
    }
  };

  /** Clicking the empty page below the last line starts writing there, as on paper:
   *  blank lines are added down to the click (unused ones are trimmed on save). */
  const writeWhereClicked = (e: React.MouseEvent<HTMLDivElement>) => {
    const editor = e.currentTarget;
    if (e.button !== 0 || e.target !== editor || isMutating) return;
    const last = editor.lastElementChild;
    if (last && e.clientY <= last.getBoundingClientRect().bottom) return;
    e.preventDefault();
    let line = last as HTMLElement | null;
    for (let i = 0; i < 60; i++) {
      if (line && line.getBoundingClientRect().bottom >= e.clientY - 8 && line !== last) break;
      line = document.createElement('p');
      line.appendChild(document.createElement('br'));
      editor.appendChild(line);
    }
    editor.focus();
    if (!line) return;
    const range = document.createRange();
    range.setStart(line, 0);
    range.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  };

  const isWriting = isAddingNew || isEditing;
  /** Runs `run` now, or after asking when it would drop unsaved writing. */
  const guardLeave = (run: () => void) => {
    if (mutationInFlight.current) return;
    if (isWriting && hasUnsavedChanges()) { setPendingLeave({ run }); return; }
    run();
  };
  const resolveLeave = (save: boolean) => {
    if (pendingRecordOpen) {
      const target = pendingRecordOpen;
      if (save) handleSave(() => leaveDraftAndOpen(target)); else leaveDraftAndOpen(target);
      return;
    }
    if (!pendingLeave) return;
    const go = () => { setPendingLeave(null); setIsAddingNew(false); setIsEditing(false); pendingLeave.run(); };
    if (save) handleSave(go); else go();
  };
  const keepWriting = () => { setPendingRecordOpen(null); setPendingLeave(null); };
  const closeEditor = () => { if (!mutationInFlight.current) { setIsAddingNew(false); setIsEditing(false); } };
  const openRecord = (id: string) => {
    if (mutationInFlight.current) return;
    if (isWriting && parentPlanet && hasUnsavedChanges()) {
      setPendingRecordOpen({ id, moonId: selectedMoonId, planetId: parentPlanet.id });
      return;
    }
    setSelectedRecordId(id);
    setIsAddingNew(false);
    setIsEditing(false);
  };
  const saveQuickNote = () => {
    const content = quickNote.trim();
    if (!content) return;
    void runMutation(() => addKnowledgeRecord({
      moonId: selectedMoonId,
      title: memoTitle(content),
      summary: '',
      sourceType: MEMO_SOURCE,
      content: content.split('\n').map(line => `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;') || '<br>'}</p>`).join(''),
      tags: [],
      understandingLevel: 50,
    }), () => setQuickNote(''), '메모를 저장하지 못했습니다. 백엔드 연결을 확인해 주세요.');
  };
  const toolbarButton = 'h-9 min-w-9 px-2.5 rounded-lg text-sm text-white/72 hover:bg-white/[0.07] hover:text-white transition-colors';

  return (
    <div className="fixed inset-0 z-[500] flex pointer-events-auto bg-base font-sans text-white">
      {operationError && (
        <p role="alert" className="absolute left-1/2 top-6 z-[400] w-[min(90vw,38rem)] -translate-x-1/2 rounded-xl border border-danger/40 bg-panel p-4 text-sm text-danger shadow-2xl">
          {operationError}
        </p>
      )}
      {(pendingRecordOpen || pendingLeave) && (
        <div role="alertdialog" aria-label="저장하지 않은 기록" className="absolute left-1/2 top-6 z-[410] w-[min(92vw,34rem)] -translate-x-1/2 rounded-2xl border border-white/15 bg-panel p-5 shadow-2xl">
          <p className="text-sm text-white/92">쓰던 기록을 아직 저장하지 않았어요. {pendingRecordOpen ? '다른 기록을 열기 전에' : '넘어가기 전에'} 어떻게 할까요?</p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button onClick={keepWriting} disabled={isMutating} className="rounded-lg px-4 py-2 text-sm text-white/78 transition-colors hover:bg-white/[0.07] hover:text-white disabled:opacity-40">계속 쓰기</button>
            <button onClick={() => resolveLeave(false)} disabled={isMutating} className="rounded-lg px-4 py-2 text-sm text-danger transition-colors hover:bg-danger/10 disabled:opacity-40">{pendingRecordOpen ? '저장 안 하고 열기' : '저장 안 하고 넘어가기'}</button>
            <button onClick={() => resolveLeave(true)} disabled={isMutating} className="rounded-lg bg-hologram-cyan px-4 py-2 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-40">{isMutating ? '저장 중…' : pendingRecordOpen ? '저장하고 열기' : '저장하고 넘어가기'}</button>
          </div>
        </div>
      )}

      {/* Left: the moon's notebook index */}
      <aside className="flex w-[380px] shrink-0 flex-col border-r border-white/[0.07] bg-panel/60">
        <div className="px-6 pt-10 pb-5" style={{ WebkitAppRegion: 'no-drag' } as any}>
          <button
            onClick={(e) => { e.stopPropagation(); guardLeave(() => { setIsAddingNew(false); setIsEditing(false); setSelectedMoonId(null); }); }}
            disabled={isMutating}
            className="text-sm text-white/65 transition-colors hover:text-white disabled:opacity-40"
          >
            ← {parentPlanet?.name ?? '행성'}으로 돌아가기
          </button>
          <button
            onClick={() => guardLeave(() => { setSelectedRecordId(null); setIsAddingNew(false); setIsEditing(false); })}
            title="위성 첫 화면으로"
            className="note-serif mt-5 block text-left text-3xl leading-tight text-white underline-offset-4 transition-colors hover:text-hologram-cyan hover:underline"
          >
            {currentMoon.name}
          </button>
          <p className="mt-2 text-sm text-white/65">
            기록 {noteRecords.length}개{memoCount > 0 && ` · 메모 ${memoCount}개`} · 평균 이해도 {avgUnderstanding}%
          </p>
        </div>

        <div className="px-6 pb-3">
          <input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="기록 검색"
            className="w-full rounded-lg border border-white/[0.08] bg-black/20 px-3.5 py-2.5 text-sm text-white outline-none transition-colors placeholder:text-white/45 focus:border-white/25"
          />
          {availableTags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {availableTags.map(tag => (
                <button
                  key={tag}
                  onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                  className={`rounded-md px-2 py-1 text-xs transition-colors ${activeTag === tag ? 'bg-white text-black' : 'bg-white/[0.05] text-white/70 hover:text-white'}`}
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
        </div>

        <nav className="custom-scrollbar flex-1 overflow-y-auto px-3 pb-3" aria-label="기록 목록">
          {visibleRecords.length > 0 ? visibleRecords.map(record => {
            const active = record.id === selectedRecordId && !isAddingNew;
            return (
              <button
                key={record.id}
                onClick={() => openRecord(record.id)}
                className={`mb-1 block w-full rounded-xl px-3.5 py-3 text-left transition-colors ${active ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'}`}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className={`truncate text-[0.95rem] ${active ? 'text-white' : 'text-white/90'}`}>{record.title}</span>
                  <span className="shrink-0 text-xs text-white/55">{relativeDate(record.updatedAt || record.createdAt)}</span>
                </div>
                {record.summary && <p className="mt-1 line-clamp-1 text-sm text-white/60">{record.summary}</p>}
                {isMemo(record) ? (
                  <span className="mt-2 inline-block rounded bg-white/[0.06] px-1.5 py-0.5 text-xs text-white/65">메모</span>
                ) : (
                  <div className="mt-2.5 h-[3px] w-full rounded-full bg-white/[0.06]">
                    <div className="h-full rounded-full bg-white/50" style={{ width: `${record.understandingLevel}%` }} />
                  </div>
                )}
              </button>
            );
          }) : (
            <p className="px-3.5 py-6 text-sm leading-6 text-white/60">
              {moonRecords.length ? '찾는 기록이 없어요. 검색어나 태그를 바꿔 보세요.' : '아직 기록이 없어요. 오른쪽에서 첫 기록을 남겨 보세요.'}
            </p>
          )}
        </nav>

        <div className="border-t border-white/[0.07] p-4">
          <button onClick={startNewEntry} disabled={isMutating} className="w-full rounded-xl bg-hologram-cyan py-3 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-50">
            새 기록 쓰기
          </button>
          <div className="mt-3 flex justify-center gap-4 text-xs text-white/55">
            <button onClick={() => setShowEditMoon(true)} className="hover:text-white">위성 이름·난이도 수정</button>
            <button onClick={() => moonRecords.length > 0 ? setShowDeleteConfirm(true) : void handleDeleteMoon().catch(cause => setOperationError(requestErrorMessage(cause, '위성을 삭제하지 못했습니다. 백엔드 연결을 확인해 주세요.')))} disabled={isMutating} className="hover:text-danger disabled:opacity-40">위성 삭제</button>
          </div>
        </div>
      </aside>

      {/* Right: the page */}
      <main className="custom-scrollbar relative flex-1 overflow-y-auto">
        {isWriting ? (
          <div className="mx-auto grid w-full max-w-[108rem] grid-cols-[minmax(0,1fr)_22rem] gap-x-16 px-16 pb-24">
            {/* Toolbar spans the page; save/cancel sit at the far right. */}
            <div className="sticky top-0 z-20 col-span-2 -mx-4 mb-10 flex items-center justify-between gap-4 bg-base/90 px-4 pt-10 pb-4 backdrop-blur-md">
              <div className="flex flex-wrap items-center gap-0.5 rounded-xl border border-white/[0.08] bg-panel p-1" role="toolbar" aria-label="서식">
                <button title="굵게" onMouseDown={(e) => { e.preventDefault(); execCommand('bold'); }} className={toolbarButton}><b>B</b></button>
                <button title="기울임" onMouseDown={(e) => { e.preventDefault(); execCommand('italic'); }} className={toolbarButton}><i className="note-serif">I</i></button>
                <button title="밑줄" onMouseDown={(e) => { e.preventDefault(); execCommand('underline'); }} className={toolbarButton}><u>U</u></button>
                <span className="mx-1 h-5 w-px bg-white/10" />
                <button title="큰 제목" onMouseDown={(e) => { e.preventDefault(); execCommand('formatBlock', '<h2>'); }} className={toolbarButton}>제목</button>
                <button title="작은 제목" onMouseDown={(e) => { e.preventDefault(); execCommand('formatBlock', '<h3>'); }} className={toolbarButton}>소제목</button>
                <button title="본문" onMouseDown={(e) => { e.preventDefault(); execCommand('formatBlock', '<p>'); }} className={toolbarButton}>본문</button>
                <span className="mx-1 h-5 w-px bg-white/10" />
                <button title="글머리 목록" onMouseDown={(e) => { e.preventDefault(); execCommand('insertUnorderedList'); }} className={toolbarButton}>목록</button>
                <button title="번호 목록" onMouseDown={(e) => { e.preventDefault(); execCommand('insertOrderedList'); }} className={toolbarButton}>번호</button>
                <button title="인용" onMouseDown={(e) => { e.preventDefault(); execCommand('formatBlock', '<blockquote>'); }} className={toolbarButton}>인용</button>
                <span className="relative">
                  <button title="표 넣기" onMouseDown={(e) => { e.preventDefault(); openTablePicker(); }} className={toolbarButton}>표</button>
                  {tablePickerOpen && <TablePicker onPick={insertTable} onClose={() => setTablePickerOpen(false)} />}
                </span>
                <button title="손그림 넣기" onMouseDown={(e) => { e.preventDefault(); openSketchPad(); }} className={toolbarButton}>스케치</button>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button onClick={closeEditor} disabled={isMutating} className="rounded-lg px-4 py-2 text-sm text-white/72 transition-colors hover:text-white disabled:opacity-40">취소</button>
                <button onClick={() => handleSave()} disabled={isMutating} className="rounded-lg bg-hologram-cyan px-6 py-2 text-sm font-medium text-black transition-colors hover:bg-white disabled:cursor-wait disabled:opacity-50">
                  {isMutating ? '저장 중…' : '저장'}
                </button>
              </div>
            </div>

            <div className="min-w-0">
              <input
                type="text"
                placeholder="제목"
                value={title}
                onChange={e => setTitle(e.target.value)}
                disabled={isMutating}
                autoFocus={isAddingNew}
                className="note-serif w-full bg-transparent text-[2.8rem] leading-tight text-white outline-none placeholder:text-white/40"
              />
              <input
                type="text"
                placeholder="한 줄로 요약하면? (복습 카드에 쓰여요)"
                value={summary}
                onChange={e => setSummary(e.target.value)}
                disabled={isMutating}
                className="mt-4 w-full border-b border-white/[0.07] bg-transparent pb-6 text-xl text-white/85 outline-none placeholder:text-white/45"
              />
              <div className="relative mt-8">
                <div
                  ref={editorRef}
                  contentEditable={!isMutating}
                  suppressContentEditableWarning
                  data-placeholder="여기에 배운 내용을 자유롭게 적어 보세요."
                  className="note-body note-serif min-h-[55vh] outline-none"
                  style={{ wordBreak: 'keep-all', overflowWrap: 'anywhere' }}
                  onFocus={(e) => { if (e.currentTarget.innerHTML === '') e.currentTarget.innerHTML = '<p><br></p>'; }}
                  onMouseDown={writeWhereClicked}
                />
                <NoteImageTools editorRef={editorRef} disabled={isMutating} onRedraw={redrawSketch} />
                <NoteTableTools editorRef={editorRef} disabled={isMutating} />
              </div>
            </div>

            {/* Properties rail */}
            <aside className="flex flex-col gap-4 self-start lg:sticky lg:top-32">
              <section className="rounded-2xl border border-white/[0.08] bg-panel p-5">
                <h2 className="text-sm text-white/70">태그</h2>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {tags.map(t => (
                    <span key={t} className="flex items-center gap-1 rounded-md bg-white/[0.08] py-1 pr-1 pl-2.5 text-sm text-white/92">
                      #{t}
                      <button onClick={() => removeTag(t)} disabled={isMutating} aria-label={`${t} 태그 빼기`} className="px-1 text-white/60 hover:text-white">×</button>
                    </span>
                  ))}
                </div>
                <input
                  type="text"
                  placeholder="태그 입력 후 Enter"
                  value={tagInput}
                  onChange={e => setTagInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
                  disabled={isMutating}
                  className="mt-3 w-full rounded-lg border border-white/[0.08] bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-white/45 focus:border-white/25"
                />
              </section>
              <section className="rounded-2xl border border-white/[0.08] bg-panel p-5">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-sm text-white/70">이해도</h2>
                  <span className="text-2xl text-white tabular-nums">{understandingLevel}%</span>
                </div>
                <input
                  type="range"
                  min="0" max="100" step="5"
                  value={understandingLevel}
                  onChange={e => setUnderstandingLevel(parseInt(e.target.value))}
                  disabled={isMutating}
                  aria-label="이해도"
                  className="note-range mt-4 w-full"
                />
                <p className="mt-3 text-sm text-white/70">{understandingLabel(understandingLevel)}</p>
                <p className="mt-2 text-xs leading-5 text-white/55">연습하거나 외계인과 통화하면 결과에 따라 저절로 조금씩 바뀌어요.</p>
              </section>
            </aside>
          </div>
        ) : selectedRecord ? (
          <div className="mx-auto grid w-full max-w-[108rem] grid-cols-[minmax(0,1fr)_22rem] gap-x-16 px-16 pt-14 pb-24">
            <article className="min-w-0">
              <button
                onClick={() => setSelectedRecordId(null)}
                className="mb-6 text-sm text-white/65 transition-colors hover:text-white"
              >
                ← {currentMoon.name} 첫 화면
              </button>
              <h1 className="note-serif text-[2.8rem] leading-tight text-white">{selectedRecord.title}</h1>
              {selectedRecord.summary && <p className="mt-4 text-xl leading-9 text-white/85">{selectedRecord.summary}</p>}
              <div className="mt-8 border-t border-white/[0.07] pt-8">
                <div
                  className="note-body note-serif"
                  style={{ wordBreak: 'keep-all', overflowWrap: 'anywhere' }}
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(assetsForDisplay(selectedRecord.content)) }}
                />
              </div>
            </article>

            <aside className="custom-scrollbar flex flex-col gap-4 self-start lg:sticky lg:top-14 lg:max-h-[calc(100vh-4.5rem)] lg:overflow-y-auto">
              <div className="flex flex-col gap-2">
                {isMemo(selectedRecord) ? (
                  <button onClick={startEdit} className="rounded-xl bg-hologram-cyan py-3 text-sm font-medium text-black transition-colors hover:bg-white">기록으로 정리하기</button>
                ) : (
                  <button onClick={() => openPractice({ kind: 'record', recordId: selectedRecord.id })} className="rounded-xl bg-hologram-cyan py-3 text-sm font-medium text-black transition-colors hover:bg-white">이 기록으로 연습하기</button>
                )}
                {!isMemo(selectedRecord) && (
                  <>
                  <button onClick={() => openTalk({ moonId: selectedMoonId, recordId: selectedRecord.id })} className="rounded-xl border border-white/[0.1] py-2.5 text-sm text-white/88 transition-colors hover:bg-white/[0.05] hover:text-white">이 기록으로 발표 연습</button>
                  <button onClick={() => openCrew({ moonId: selectedMoonId, recordId: selectedRecord.id })} className="rounded-xl border border-white/[0.1] py-2.5 text-sm text-white/88 transition-colors hover:bg-white/[0.05] hover:text-white">이 기록으로 로봇 교정</button>
                  <button onClick={() => openDocking({ moonId: selectedMoonId, recordId: selectedRecord.id })} className="rounded-xl border border-white/[0.1] py-2.5 text-sm text-white/88 transition-colors hover:bg-white/[0.05] hover:text-white">이 기록으로 도킹 작전</button>
                  {simIdOf(selectedRecord) && <button onClick={() => openSim({ moonId: selectedMoonId, recordId: selectedRecord.id, simId: simIdOf(selectedRecord) ?? undefined })} className="rounded-xl border border-white/[0.1] py-2.5 text-sm text-white/88 transition-colors hover:bg-white/[0.05] hover:text-white">이 실험 다시 하기</button>}
                  <button onClick={() => setCapsuleBuryFor(selectedRecord.id)} className="rounded-xl border border-white/[0.1] py-2.5 text-sm text-white/88 transition-colors hover:bg-white/[0.05] hover:text-white">시간 캡슐 묻기</button>
                  {capsuleCount > 0 && <button onClick={() => setCapsuleVaultOpen(true)} className="py-1 text-sm text-white/55 transition-colors hover:text-white">캡슐 보관함 ({capsuleCount})</button>}
                  </>
                )}
                {!isMemo(selectedRecord) && (
                  <button onClick={() => setExtractingFor([selectedRecord.id])} className="rounded-xl border border-white/[0.1] py-2.5 text-sm text-white/88 transition-colors hover:bg-white/[0.05] hover:text-white">용어 뽑기</button>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={startEdit} className="rounded-xl border border-white/[0.1] py-2.5 text-sm text-white/88 transition-colors hover:bg-white/[0.05] hover:text-white">수정</button>
                  <button onClick={() => setShowRecordDeleteConfirm(true)} disabled={isMutating} className="rounded-xl border border-white/[0.1] py-2.5 text-sm text-white/72 transition-colors hover:border-danger/40 hover:text-danger disabled:opacity-40">삭제</button>
                </div>
              </div>
              {isMemo(selectedRecord) ? (
              <section className="rounded-2xl border border-white/[0.08] bg-panel p-5 text-sm leading-6 text-white/78">
                메모는 복습과 퀴즈에 쓰이지 않아요. 내용을 다듬어 기록으로 정리하면 그때부터 복습에 들어가요.
              </section>
              ) : (
              <section className="rounded-2xl border border-white/[0.08] bg-panel p-5">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-sm text-white/70">이해도</h2>
                  <span className="text-2xl text-white tabular-nums">{selectedRecord.understandingLevel}%</span>
                </div>
                <div className="mt-3 h-1.5 w-full rounded-full bg-white/[0.08]">
                  <div className="h-full rounded-full bg-hologram-cyan" style={{ width: `${selectedRecord.understandingLevel}%` }} />
                </div>
                <p className="mt-3 text-sm text-white/70">{understandingLabel(selectedRecord.understandingLevel)}</p>
              </section>
              )}
              <section className="rounded-2xl border border-white/[0.08] bg-panel p-5 text-sm">
                <dl className="grid grid-cols-[5rem_1fr] gap-y-2.5">
                  <dt className="text-white/65">작성</dt>
                  <dd className="text-white/90">{new Date(selectedRecord.createdAt).toLocaleDateString()}</dd>
                  <dt className="text-white/65">수정</dt>
                  <dd className="text-white/90">{relativeDate(selectedRecord.updatedAt || selectedRecord.createdAt)}</dd>
                  <dt className="text-white/65">다음 복습</dt>
                  <dd className="text-white/90">{selectedRecord.nextReviewDate ? new Date(selectedRecord.nextReviewDate).toLocaleDateString() : '아직 없음'}</dd>
                </dl>
                <h2 className="mt-5 text-white/65">태그</h2>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {selectedRecord.tags.length > 0
                    ? selectedRecord.tags.map(t => <span key={t} className="rounded-md bg-white/[0.08] px-2.5 py-1 text-white/90">#{t}</span>)
                    : <span className="text-white/55">없음</span>}
                </div>
              </section>
              {!isMemo(selectedRecord) && <ConceptChips key={`concepts:${selectedRecord.id}`} recordId={selectedRecord.id} />}
              <RelatedRecords key={`${selectedRecord.id}:${selectedRecord.updatedAt ?? ''}`} recordId={selectedRecord.id} />
              <PastSessions key={`past:${selectedRecord.id}:${selectedRecord.updatedAt ?? ''}`} recordId={selectedRecord.id} moonId={selectedRecord.moonId} />
            </aside>
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-[108rem] grid-cols-[minmax(0,1fr)_22rem] gap-x-16 px-16 pt-16 pb-24">
            <div className="min-w-0">
              <p className="text-white/70">{parentPlanet?.name ?? ''}</p>
              <h1 className="note-serif mt-1 text-6xl leading-tight text-white">{currentMoon.name}</h1>
              <MoonGrowthLine moonId={selectedMoonId} />

              <div className="mt-10 rounded-2xl border border-white/[0.1] bg-panel p-6 transition-colors focus-within:border-white/25">
                <textarea
                  value={quickNote}
                  onChange={e => setQuickNote(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveQuickNote(); } }}
                  placeholder="떠오른 생각을 바로 적어 두세요. 나중에 다듬으면 돼요."
                  rows={5}
                  disabled={isMutating}
                  className="note-serif w-full resize-none bg-transparent text-xl leading-9 text-white/95 outline-none placeholder:text-white/50"
                />
                <div className="mt-3 flex items-center justify-between gap-4">
                  <span className="text-sm text-white/60">Ctrl + Enter로 저장</span>
                  <div className="flex gap-2">
                    <button onClick={startNewEntry} className="rounded-lg px-4 py-2 text-sm text-white/78 transition-colors hover:text-white">제대로 쓰기</button>
                    <button onClick={saveQuickNote} disabled={isMutating || !quickNote.trim()} className="rounded-lg bg-hologram-cyan px-5 py-2 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-30">메모 저장</button>
                  </div>
                </div>
              </div>

              <section className="mt-14">
                <h2 className="text-lg text-white">최근 기록</h2>
                {moonRecords.length > 0 ? (
                  <ul className="mt-4 grid gap-3 xl:grid-cols-2">
                    {moonRecords.slice(0, 8).map(record => (
                      <li key={record.id}>
                        <button onClick={() => openRecord(record.id)} className="flex h-full w-full flex-col rounded-2xl border border-white/[0.08] p-5 text-left transition-colors hover:border-white/20 hover:bg-white/[0.03]">
                          <span className="flex items-baseline justify-between gap-4">
                            <span className="note-serif truncate text-xl text-white">{record.title}</span>
                            <span className="shrink-0 text-sm text-white/60">{relativeDate(record.updatedAt || record.createdAt)}</span>
                          </span>
                          <span className="mt-2 line-clamp-2 text-white/72">{record.summary || previewText(record.content) || '내용 없음'}</span>
                          {isMemo(record) ? (
                            <span className="mt-4 text-sm text-white/60">메모</span>
                          ) : (
                          <span className="mt-4 flex items-center gap-3">
                            <span className="h-1 flex-1 rounded-full bg-white/[0.08]"><span className="block h-full rounded-full bg-white/60" style={{ width: `${record.understandingLevel}%` }} /></span>
                            <span className="text-sm text-white/70 tabular-nums">{record.understandingLevel}%</span>
                          </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-4 rounded-2xl border border-dashed border-white/[0.12] px-6 py-10 text-white/70">
                    아직 기록이 없어요. 위 칸에 짧게 적거나, "제대로 쓰기"로 정리된 기록을 남겨 보세요.
                  </p>
                )}
              </section>
              {parentPlanet && <SupplyBox key={selectedMoonId} planetId={parentPlanet.id} moonId={selectedMoonId} />}
            </div>

            <aside className="flex flex-col gap-4 self-start pt-12 lg:sticky lg:top-8">
              <section className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.08]">
                <div className="bg-panel p-5"><p className="text-sm text-white/70">기록 · 메모</p><p className="mt-1 text-3xl text-white tabular-nums">{noteRecords.length}<span className="text-lg text-white/60"> · {memoCount}</span></p></div>
                <div className="bg-panel p-5"><p className="text-sm text-white/70">평균 이해도</p><p className="mt-1 text-3xl text-white tabular-nums">{avgUnderstanding}%</p></div>
                <div className="col-span-2 bg-panel p-5"><p className="text-sm text-white/70">오늘 복습할 기록</p><p className="mt-1 text-3xl text-white tabular-nums">{dueCount}</p></div>
              </section>
              <button onClick={() => openPractice({ kind: 'moon', moonId: selectedMoonId })} className="rounded-xl bg-hologram-cyan py-3 text-sm font-medium text-black transition-colors hover:bg-white">이 위성 연습하기</button>
              <button onClick={() => openDocking({ moonId: selectedMoonId })} disabled={noteRecords.length === 0} className="rounded-xl border border-white/[0.1] py-3 text-sm text-white/88 transition-colors hover:bg-white/[0.05] hover:text-white disabled:opacity-40">도킹 작전 (순서 맞추기)</button>
              <button onClick={() => openSim({ moonId: selectedMoonId })} className="rounded-xl border border-white/[0.1] py-3 text-sm text-white/88 transition-colors hover:bg-white/[0.05] hover:text-white">시뮬레이션 실험실</button>
              <button onClick={() => openCrew({ moonId: selectedMoonId })} disabled={noteRecords.length === 0} className="rounded-xl border border-white/[0.1] py-3 text-sm text-white/88 transition-colors hover:bg-white/[0.05] hover:text-white disabled:opacity-40">훈련 로봇 교정</button>
              <button onClick={() => openTalk({ moonId: selectedMoonId })} disabled={noteRecords.length === 0} className="rounded-xl border border-white/[0.1] py-3 text-sm text-white/88 transition-colors hover:bg-white/[0.05] hover:text-white disabled:opacity-40">발표 연습</button>
              <button onClick={() => setIsIngestModalOpen(true)} className="rounded-xl border border-white/[0.1] py-3 text-sm text-white/88 transition-colors hover:bg-white/[0.05] hover:text-white">PDF·웹·글에서 기록 만들기</button>
              {availableTags.length > 0 && (
                <section className="rounded-2xl border border-white/[0.08] bg-panel p-5">
                  <h2 className="text-sm text-white/70">태그</h2>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {availableTags.map(tag => (
                      <button key={tag} onClick={() => setActiveTag(activeTag === tag ? null : tag)} className={`rounded-md px-2.5 py-1 text-sm transition-colors ${activeTag === tag ? 'bg-white text-black' : 'bg-white/[0.07] text-white/85 hover:text-white'}`}>#{tag}</button>
                    ))}
                  </div>
                </section>
              )}
            </aside>
          </div>
        )}
      </main>

      {extractingFor && parentPlanet && (
        <TermExtractModal recordIds={extractingFor} planetId={parentPlanet.id} moonId={currentMoon.id} onClose={() => setExtractingFor(null)} />
      )}

      {showDrawingPad && (
        <DrawingPad
          initial={redrawing?.src}
          onInsert={(dataUrl) => void insertSketch(dataUrl)}
          onCancel={closeDrawingPad}
        />
      )}

      {showEditMoon && (
        <AddSubjectModal
          title="지식 노드(위성) 수정"
          placeholder="위성 이름"
          initialName={currentMoon.name}
          initialDifficulty={currentMoon.difficulty}
          onClose={() => setShowEditMoon(false)}
          onSubmit={(name, difficulty) => parentPlanet
            ? updateMoon(parentPlanet.id, currentMoon.id, name, difficulty)
            : Promise.reject(new ApiRequestError('행성을 찾을 수 없습니다. 다시 시도해 주세요.'))}
        />
      )}

      {showRecordDeleteConfirm && selectedRecord && (
        <ConfirmModal
          title={isMemo(selectedRecord) ? '메모 삭제' : '기록 삭제'}
          message={`'${selectedRecord.title}'을(를) 지우면 되돌릴 수 없어요. 이 기록의 스케치 이미지와 퀴즈도 함께 지워져요. 지울까요?`}
          confirmText="삭제"
          cancelText="취소"
          isDestructive={true}
          onConfirm={async () => { setShowRecordDeleteConfirm(false); handleDelete(); }}
          onCancel={() => setShowRecordDeleteConfirm(false)}
        />
      )}

      {showDeleteConfirm && (
        <ConfirmModal
          title="위성 삭제"
          message={`이 위성을 지우면 안의 기록·메모 ${moonRecords.length}개도 함께 지워지고 되돌릴 수 없어요. 지울까요?`}
          confirmText="위성 삭제"
          cancelText="취소"
          isDestructive={true}
          onConfirm={handleDeleteMoon}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}

      {isIngestModalOpen && (
        <ImportModal
          moonId={currentMoon.id}
          onImported={ids => setExtractingFor(ids)}
          onClose={() => setIsIngestModalOpen(false)}
        />
      )}
    </div>
  );
};

