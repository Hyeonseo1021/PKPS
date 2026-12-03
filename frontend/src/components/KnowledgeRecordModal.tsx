import { useState, useRef } from 'react';
import { useAppStore } from '../store/appStore';
import { AddSubjectModal } from './AddSubjectModal';
import { ConfirmModal } from './ConfirmModal';
import { IngestPaperModal } from './IngestPaperModal';
import { sanitizeHtml } from '../utils/sanitizeHtml';
import { ApiRequestError, requestErrorMessage } from '../utils/apiError';

// --- 드로잉 패드 모달 컴포넌트 ---
const DrawingPadModal = ({ onInsert, onCancel }: { onInsert: (dataUrl: string) => void, onCancel: () => void }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
    setIsDrawing(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.strokeStyle = '#00e5ff'; // Hologram cyan
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.stroke();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/80 backdrop-blur-md">
      <div className="bg-[#030508] border border-white/20 p-6 rounded-3xl flex flex-col items-center shadow-2xl">
        <h3 className="text-white/60 mb-4 tracking-widest text-sm font-bold uppercase">SKETCH PAD</h3>
        <canvas
          ref={canvasRef}
          width={800}
          height={500}
          onMouseDown={startDrawing}
          onMouseMove={draw}
          onMouseUp={stopDrawing}
          onMouseOut={stopDrawing}
          className="bg-black/50 border border-white/10 rounded-2xl cursor-crosshair shadow-inner"
        />
        <div className="flex gap-4 mt-6 w-full justify-end">
          <button onClick={onCancel} className="px-6 py-2 rounded-full text-white/50 hover:text-white transition-colors font-bold text-[11px] tracking-widest">CANCEL</button>
          <button onClick={() => {
            if (canvasRef.current) {
               // 투명 배경을 검은색으로 채워서 변환
               const tmpCanvas = document.createElement('canvas');
               tmpCanvas.width = 800; tmpCanvas.height = 500;
               const tCtx = tmpCanvas.getContext('2d');
               if (tCtx) {
                 tCtx.fillStyle = '#0a0a0a';
                 tCtx.fillRect(0,0,800,500);
                 tCtx.drawImage(canvasRef.current, 0, 0);
                 onInsert(tmpCanvas.toDataURL('image/png'));
               }
            }
          }} className="px-6 py-2 rounded-full bg-[#00e5ff] text-black font-bold text-[11px] tracking-widest shadow-[0_0_15px_rgba(0,229,255,0.3)] hover:bg-white transition-all">
            INSERT SKETCH
          </button>
        </div>
      </div>
    </div>
  );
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
  const setAlienEncounterMoonId = useAppStore(s => s.setAlienEncounterMoonId);
  const setAlienEncounterRecordId = useAppStore(s => s.setAlienEncounterRecordId);

  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  const [showEditMoon, setShowEditMoon] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showDrawingPad, setShowDrawingPad] = useState(false);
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

  const editorRef = useRef<HTMLDivElement>(null);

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

  const avgUnderstanding = moonRecords.length > 0
    ? Math.round(moonRecords.reduce((sum, r) => sum + r.understandingLevel, 0) / moonRecords.length)
    : 0;
  const availableTags = [...new Set(moonRecords.flatMap(record => record.tags))].sort();
  const visibleRecords = moonRecords.filter(record => {
    const query = searchQuery.trim().toLowerCase();
    const matchesQuery = !query || [record.title, record.summary, record.content, ...record.tags]
      .join(' ')
      .toLowerCase()
      .includes(query);
    return matchesQuery && (!activeTag || record.tags.includes(activeTag));
  });

  const startNewEntry = () => {
    if (mutationInFlight.current) return;
    setOperationError('');
    setSelectedRecordId(null);
    setIsAddingNew(true);
    setIsEditing(false);
    setTitle('');
    setSummary('');
    setTags([]);
    setUnderstandingLevel(50);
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
      setIsEditing(true);
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerHTML = sanitizeHtml(selectedRecord.content);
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

  const handleSave = () => {
    const content = sanitizeHtml(editorRef.current?.innerHTML || '');
    if (!title.trim() && !content.trim()) return;

    if (isEditing && selectedRecordId) {
      void runMutation(() => updateKnowledgeRecord(selectedRecordId, {
        title: title || new Date().toLocaleDateString() + ' 의 기록',
        summary,
        content,
        tags,
        understandingLevel
      }), () => setIsEditing(false), '기록을 수정하지 못했습니다. 백엔드 연결을 확인해 주세요.');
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

  const insertSketch = (dataUrl: string) => {
    editorRef.current?.focus();
    // 브라우저에 따라 약간 차이가 있을 수 있지만, 기본적으로 이미지 삽입
    document.execCommand('insertImage', false, dataUrl);
    setShowDrawingPad(false);

    // 강제로 스타일을 주기 위해 마지막 이미지 태그를 찾아서 클래스 부여 (선택사항)
    setTimeout(() => {
      if (editorRef.current) {
        const imgs = editorRef.current.querySelectorAll('img');
        const lastImg = imgs[imgs.length - 1];
        if (lastImg) {
          lastImg.style.maxWidth = '100%';
          lastImg.style.borderRadius = '16px';
          lastImg.style.marginTop = '1rem';
          lastImg.style.marginBottom = '1rem';
          lastImg.style.border = '1px solid rgba(255,255,255,0.1)';
        }
      }
    }, 50);
  };

  return (
    <div className="fixed inset-0 z-[500] flex items-center justify-center pointer-events-auto bg-[#030508] font-sans">

      {/* 1. 배경 */}
      <div className="absolute inset-0 z-0">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_0%,#030508_80%)] opacity-90 pointer-events-none" />
        <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(0,229,255,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(0,229,255,0.03)_1px,transparent_1px)] bg-[length:40px_40px] opacity-20" />
      </div>

      {operationError && (
        <p role="alert" className="absolute left-1/2 top-32 z-[400] w-[min(90vw,38rem)] -translate-x-1/2 rounded-xl border border-red-400/40 bg-[#240d16]/95 p-4 text-sm text-red-100 shadow-2xl">
          {operationError}
        </p>
      )}

      <div className="relative w-full h-full overflow-hidden flex flex-col z-10">

        {/* 2. 상단 헤더 */}
        <div className="flex justify-between items-center bg-black/40 backdrop-blur-3xl px-10 pt-12 pb-5 border-b border-white/10 shrink-0 shadow-[0_10px_40px_rgba(0,0,0,0.5)]">
          <div className="flex items-center gap-4">
            <span className="w-2.5 h-2.5 bg-[#00e5ff] rounded-full animate-pulse shadow-[0_0_12px_#00e5ff]" />
            <h2 className="text-sm font-medium text-white/90 tracking-[0.22em] uppercase pt-px cursor-pointer hover:text-white" onClick={() => { if (!mutationInFlight.current) { setSelectedRecordId(null); setIsAddingNew(false); setIsEditing(false); } }}>
              학습 노드 <span className="text-[#00e5ff]/60 mx-2">|</span> {currentMoon.name}
            </h2>
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (!mutationInFlight.current) setSelectedMoonId(null);
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (!mutationInFlight.current) setSelectedMoonId(null);
            }}
            style={{ WebkitAppRegion: 'no-drag', pointerEvents: 'auto' } as any}
            disabled={isMutating}
            className="px-6 py-2.5 bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 hover:text-white hover:border-red-500/40 transition-all text-xs tracking-[0.16em] rounded-full font-bold shadow-[0_0_15px_rgba(239,68,68,0.1)] relative z-[9999] disabled:opacity-50"
          >
            닫기
          </button>
        </div>

        {/* 3. 메인 뷰 */}
        <div className="flex-1 flex overflow-hidden">

          <div className="flex-1 bg-black/20 flex flex-col relative overflow-hidden transition-all duration-500">
            {(isAddingNew || isEditing) ? (
              // -----------------------------------------------------
              // 1. 진짜 공책(노트)처럼 넓게 쓰는 에디터 모드
              // -----------------------------------------------------
              <div className="absolute inset-0 flex flex-col z-10 items-center overflow-y-auto custom-scrollbar">
                <div className="w-full max-w-4xl px-8 py-16 flex flex-col min-h-full">

                  {/* 상단 컨트롤 바 */}
                  <div className="mb-12 flex justify-between items-center shrink-0">
                    <button onClick={() => { setIsAddingNew(false); setIsEditing(false); }} disabled={isMutating} className="text-white/40 hover:text-white transition-colors text-[11px] tracking-[0.2em] font-bold disabled:opacity-40">
                      ← ABORT EDITING
                    </button>
                    <button onClick={handleSave} disabled={isMutating} className="px-8 py-3 rounded-full bg-[#00e5ff] text-black hover:bg-white transition-all font-bold tracking-[0.2em] text-[11px] shadow-[0_0_20px_rgba(0,229,255,0.3)] disabled:cursor-wait disabled:opacity-50">
                      {isMutating ? '저장 중...' : isEditing ? 'COMMIT UPDATE' : 'COMMIT ARCHIVE'}
                    </button>
                  </div>

                  {/* 메인 타이틀 */}
                  <input
                    type="text"
                    placeholder="제목 없는 기록 (빈칸 시 날짜 자동 채워짐)"
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    disabled={isMutating}
                    className="w-full bg-transparent text-5xl font-light text-white outline-none placeholder:text-white/20 tracking-tight mb-8 shrink-0"
                  />

                  {/* 핵심 요약 */}
                  <input
                    type="text"
                    placeholder="핵심 내용을 한 줄로 요약하세요 (선택)..."
                    value={summary}
                    onChange={e => setSummary(e.target.value)}
                    disabled={isMutating}
                    className="w-full bg-transparent border-l-4 border-[#00e5ff]/50 pl-6 py-2 text-[#00e5ff] text-lg font-light outline-none placeholder:text-[#00e5ff]/30 mb-12 transition-all focus:border-[#00e5ff] shrink-0"
                  />

                  {/* 플로팅 툴바 */}
                  <div className="flex items-center gap-2 mb-8 bg-white/5 border border-white/10 rounded-2xl p-2 w-max backdrop-blur-md sticky top-4 z-50 shadow-2xl shrink-0">
                    <button onMouseDown={(e) => { e.preventDefault(); execCommand('bold'); }} className="w-10 h-10 rounded-xl hover:bg-white/10 text-white/60 hover:text-white transition-colors flex items-center justify-center"><b className="font-serif">B</b></button>
                    <button onMouseDown={(e) => { e.preventDefault(); execCommand('italic'); }} className="w-10 h-10 rounded-xl hover:bg-white/10 text-white/60 hover:text-white transition-colors flex items-center justify-center"><i className="font-serif">I</i></button>
                    <button onMouseDown={(e) => { e.preventDefault(); execCommand('underline'); }} className="w-10 h-10 rounded-xl hover:bg-white/10 text-white/60 hover:text-white transition-colors flex items-center justify-center"><u className="font-serif">U</u></button>
                    <div className="w-px h-6 bg-white/10 mx-2" />
                    <select onChange={(e) => execCommand('fontSize', e.target.value)} className="bg-transparent text-white/70 text-sm px-3 py-1.5 outline-none cursor-pointer">
                      <option value="3" className="bg-black">본문</option>
                      <option value="5" className="bg-black">제목 2</option>
                      <option value="7" className="bg-black">제목 1</option>
                    </select>
                    <div className="w-px h-6 bg-white/10 mx-2" />
                    <input type="color" onChange={(e) => execCommand('foreColor', e.target.value)} className="w-8 h-8 rounded-lg cursor-pointer bg-transparent border-0" title="글자 색상" />
                    <div className="w-px h-6 bg-white/10 mx-2" />
                    {/* 스케치 추가 버튼 */}
                    <button onMouseDown={(e) => { e.preventDefault(); setShowDrawingPad(true); }} className="px-4 h-10 rounded-xl bg-[#00e5ff]/10 text-[#00e5ff] hover:bg-[#00e5ff]/20 font-bold text-[10px] tracking-widest flex items-center justify-center transition-colors">
                      ✏️ SKETCH
                    </button>
                  </div>

                  {/* 본문 에디터 영역 */}
                  <div
                    ref={editorRef}
                    contentEditable={!isMutating}
                    suppressContentEditableWarning
                    className="w-full flex-1 outline-none text-white/85 text-lg font-light leading-relaxed tracking-wide placeholder:text-white/20 min-h-[40vh]"
                    style={{ wordBreak: 'break-word' }}
                    onFocus={(e) => { if (e.currentTarget.innerHTML === '') e.currentTarget.innerHTML = '<p><br></p>'; }}
                  ></div>

                  <div className="h-px w-full bg-white/10 my-16 shrink-0" />

                  {/* 푸터 영역: 메타데이터 (태그 & 이해도) */}
                  <div className="grid grid-cols-2 gap-16 mb-20 shrink-0">
                    <div>
                      <h3 className="text-white/40 text-[10px] tracking-[0.3em] font-bold mb-5 uppercase">KEYWORDS / TAGS</h3>
                      <div className="flex flex-col gap-3">
                        <div className="flex flex-wrap gap-2 mb-2">
                          {tags.map(t => (
                            <span key={t} className="px-3 py-1.5 bg-[#00e5ff]/10 border border-[#00e5ff]/30 rounded-full text-[#00e5ff] text-[10px] tracking-widest flex items-center gap-2 font-medium">
                              #{t}
                              <button onClick={() => removeTag(t)} disabled={isMutating} className="text-[#00e5ff]/50 hover:text-white disabled:opacity-40">✕</button>
                            </span>
                          ))}
                        </div>
                        <input
                          type="text"
                          placeholder="태그 입력 후 Enter..."
                          value={tagInput}
                          onChange={e => setTagInput(e.target.value)}
                          onKeyDown={e => e.key === 'Enter' && addTag()}
                          disabled={isMutating}
                          className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-[11px] tracking-wide text-white outline-none focus:border-[#00e5ff]/50 placeholder:text-white/20 transition-all"
                        />
                      </div>
                    </div>
                    <div>
                      <h3 className="text-white/40 text-[10px] tracking-[0.3em] font-bold mb-5 uppercase">UNDERSTANDING INTEGRITY</h3>
                      <div className="flex flex-col gap-3 mt-4">
                        <div className="flex justify-between text-[#00e5ff] text-[10px] font-bold tracking-widest">
                          <span>LOW</span>
                          <span className="text-xl">{understandingLevel}%</span>
                          <span>HIGH</span>
                        </div>
                        <div className="relative pt-4">
                          <input
                            type="range"
                            min="0" max="100"
                            value={understandingLevel}
                            onChange={e => setUnderstandingLevel(parseInt(e.target.value))}
                            disabled={isMutating}
                            className="w-full h-2 bg-white/10 rounded-full appearance-none cursor-pointer outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                </div>
              </div>
            ) : selectedRecord ? (
              // -----------------------------------------------------
              // 2. 노트 조회 모드
              // -----------------------------------------------------
              <div className="absolute inset-0 p-10 lg:p-16 overflow-y-auto custom-scrollbar flex flex-col items-center">
                <div className="w-full max-w-4xl flex flex-col min-h-full">
                  <div className="mb-12 flex justify-between items-center shrink-0">
                    <button onClick={() => setSelectedRecordId(null)} className="text-white/40 hover:text-white transition-colors text-[11px] tracking-[0.2em] font-bold">
                      ← BACK TO TIMELINE
                    </button>
                    <div className="flex gap-3">
                      {selectedRecord.reviewStage !== undefined && selectedRecord.reviewStage < 4 && (
                        <button onClick={() => void runMutation(() => updateKnowledgeRecord(selectedRecord.id, { reviewStage: (selectedRecord.reviewStage || 0) + 1 }), () => {}, '복습 완료를 저장하지 못했습니다. 다시 시도해 주세요.')} disabled={isMutating} className="px-6 py-2.5 rounded-full bg-[#a855f7]/10 border border-[#a855f7]/30 text-[#a855f7] hover:bg-[#a855f7]/20 hover:text-white transition-all text-[10px] font-bold tracking-[0.2em] shadow-[0_0_15px_rgba(168,85,247,0.15)] disabled:opacity-50">
                          MARK REVIEWED
                        </button>
                      )}
                      <button onClick={startEdit} className="px-6 py-2.5 rounded-full bg-[#00e5ff]/10 border border-[#00e5ff]/30 text-[#00e5ff] hover:bg-[#00e5ff]/20 hover:text-white transition-all text-[10px] font-bold tracking-[0.2em]">
                        EDIT
                      </button>
                      <button onClick={handleDelete} disabled={isMutating} className="px-6 py-2.5 rounded-full bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20 hover:text-white transition-all text-[10px] font-bold tracking-[0.2em] disabled:opacity-50">
                        DELETE
                      </button>
                    </div>
                  </div>

                  <div className="flex justify-between items-start mb-12">
                    <h3 className="text-white text-5xl font-light tracking-tight">
                      {selectedRecord.title}
                    </h3>
                  </div>

                  {selectedRecord.summary && (
                    <div className="p-6 mb-12 bg-white/5 border border-white/10 rounded-2xl text-[#00e5ff]/90 text-lg font-light leading-relaxed backdrop-blur-sm border-l-4 border-l-[#00e5ff]/50">
                      {selectedRecord.summary}
                    </div>
                  )}

                  <div
                    className="text-white/85 text-lg font-light leading-relaxed tracking-wide break-words"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(selectedRecord.content) }}
                  />

                  <div className="h-px w-full bg-white/10 my-16 shrink-0" />

                  {/* View Meta */}
                  <div className="grid grid-cols-2 gap-16 mb-20 shrink-0">
                    <div>
                      <h3 className="text-white/40 text-[10px] tracking-[0.3em] font-bold mb-5 uppercase">KEYWORDS / TAGS</h3>
                      <div className="flex flex-wrap gap-2">
                        {selectedRecord.tags.length > 0 ? selectedRecord.tags.map(t => (
                          <span key={t} className="px-3 py-1.5 bg-white/5 border border-white/10 rounded-full text-white/70 text-[10px] tracking-widest font-medium">
                            #{t}
                          </span>
                        )) : (
                          <span className="text-white/30 text-[11px] font-light">No tags attached.</span>
                        )}
                      </div>
                    </div>
                    <div>
                      <h3 className="text-white/40 text-[10px] tracking-[0.3em] font-bold mb-5 uppercase">UNDERSTANDING INTEGRITY</h3>
                      <div className="p-6 border border-[#00e5ff]/20 bg-[#00e5ff]/5 rounded-2xl mt-4">
                        <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden mb-4">
                          <div
                            className="h-full bg-[#00e5ff] shadow-[0_0_10px_#00e5ff] transition-all duration-1000 rounded-full"
                            style={{ width: `${selectedRecord.understandingLevel}%` }}
                          />
                        </div>
                        <p className="text-right text-[#00e5ff] text-[11px] font-bold tracking-[0.2em]">{selectedRecord.understandingLevel}% INTEGRITY</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              // -----------------------------------------------------
              // 3. 타임라인 & 빠른 입력 대시보드 (노트 미선택시)
              // -----------------------------------------------------
              <div className="absolute inset-0 flex flex-col items-center overflow-y-auto custom-scrollbar pt-20 pb-20">
                <div className="w-full flex flex-col px-8 lg:px-16 xl:px-24">
                  <section className="mb-16 w-full">
                    <div className="mb-8 flex flex-col justify-between gap-6 border-b border-white/10 pb-8 md:flex-row md:items-end">
                      <div>
                        <p className="mb-3 text-xs font-bold tracking-[0.22em] text-[#00e5ff] uppercase">학습 정리</p>
                        <h1 className="mb-3 text-4xl font-light tracking-tight text-white md:text-5xl">{currentMoon.name}</h1>
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <button onClick={() => setShowEditMoon(true)} className="rounded-xl border border-white/15 px-4 py-2.5 text-xs font-bold tracking-widest text-white/60 transition-colors hover:bg-white/10 hover:text-white">수정</button>
                        <button onClick={() => moonRecords.length > 0 ? setShowDeleteConfirm(true) : void handleDeleteMoon().catch(cause => setOperationError(requestErrorMessage(cause, '위성을 삭제하지 못했습니다. 백엔드 연결을 확인해 주세요.')))} disabled={isMutating} className="rounded-xl border border-red-500/25 px-4 py-2.5 text-xs font-bold tracking-widest text-red-400 transition-colors hover:bg-red-500/20 hover:text-white disabled:opacity-50">삭제</button>
                      </div>
                    </div>

                    <div className="mb-8 grid gap-3 sm:grid-cols-3">
                      <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><p className="text-xs font-bold tracking-[0.16em] text-white/35 uppercase">기록 수</p><p className="mt-2 text-4xl font-light text-white">{moonRecords.length}</p></div>
                      <div className="rounded-2xl border border-[#00e5ff]/20 bg-[#00e5ff]/[0.05] p-5"><p className="text-xs font-bold tracking-[0.16em] text-[#00e5ff]/60 uppercase">평균 이해도</p><p className="mt-2 text-4xl font-light text-[#00e5ff]">{avgUnderstanding}<span className="ml-1 text-lg text-[#00e5ff]/50">%</span></p></div>
                      <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><p className="text-xs font-bold tracking-[0.16em] text-white/35 uppercase">마지막 기록</p><p className="mt-3 text-base text-white/75">{moonRecords[0] ? new Date(moonRecords[0].updatedAt || moonRecords[0].createdAt).toLocaleDateString() : '기록 없음'}</p></div>
                    </div>

                    <div className="mb-8 grid gap-3 md:grid-cols-[1fr_1fr_auto]">
                      <button onClick={() => setIsIngestModalOpen(true)} className="rounded-2xl border border-blue-400/20 bg-gradient-to-r from-blue-500/10 to-purple-500/10 px-5 py-4 text-sm font-bold tracking-[0.12em] text-blue-200 transition-all hover:border-blue-400/50 hover:text-white">자료 가져오기</button>
                      <button onClick={() => { setAlienEncounterRecordId(null); setAlienEncounterMoonId(selectedMoonId); }} className="rounded-2xl border border-orange-400/20 bg-gradient-to-r from-red-500/10 to-orange-500/10 px-5 py-4 text-sm font-bold tracking-[0.12em] text-orange-200 transition-all hover:border-orange-400/50 hover:text-white">자가 점검</button>
                      <button onClick={startNewEntry} className="rounded-2xl bg-[#00e5ff] px-6 py-4 text-sm font-bold tracking-[0.12em] text-black shadow-[0_0_24px_rgba(0,229,255,0.28)] transition-all hover:bg-white">+ 새 기록</button>
                    </div>

                    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
                      <section className="min-w-0">
                        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><h2 className="text-lg font-medium text-white">학습 기록</h2><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="기록·요약·태그 검색" className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-white/25 focus:border-[#00e5ff]/50 sm:w-72" /></div>
                        {availableTags.length > 0 && <div className="mb-4 flex flex-wrap gap-2"><button onClick={() => setActiveTag(null)} className={`rounded-full px-3 py-1.5 text-[10px] font-bold tracking-wider transition-colors ${!activeTag ? 'bg-[#00e5ff] text-black' : 'border border-white/10 text-white/45 hover:text-white'}`}>전체</button>{availableTags.map(tag => <button key={tag} onClick={() => setActiveTag(activeTag === tag ? null : tag)} className={`rounded-full px-3 py-1.5 text-[10px] font-bold tracking-wider transition-colors ${activeTag === tag ? 'bg-[#00e5ff]/20 text-[#00e5ff] ring-1 ring-[#00e5ff]/40' : 'border border-white/10 text-white/45 hover:text-white'}`}>#{tag}</button>)}</div>}
                        {visibleRecords.length > 0 ? <div className="grid gap-3 md:grid-cols-2">{visibleRecords.map(record => <button key={record.id} onClick={() => { setSelectedRecordId(record.id); setIsAddingNew(false); setIsEditing(false); }} className="group rounded-2xl border border-white/10 bg-white/[0.035] p-5 text-left transition-all hover:-translate-y-0.5 hover:border-[#00e5ff]/45 hover:bg-[#00e5ff]/[0.06]"><div className="mb-4 flex items-start justify-between gap-4"><h3 className="line-clamp-2 text-lg font-medium leading-snug text-white group-hover:text-[#00e5ff]">{record.title}</h3><span className="shrink-0 text-[10px] text-white/35">{new Date(record.createdAt).toLocaleDateString()}</span></div><p className="mb-4 line-clamp-2 text-sm leading-6 text-white/50">{record.summary || '요약 없음'}</p><div className="flex items-center justify-between gap-3 border-t border-white/5 pt-3"><div className="flex min-w-0 gap-1.5 overflow-hidden">{record.tags.slice(0, 2).map(tag => <span key={tag} className="truncate rounded bg-white/5 px-2 py-1 text-[9px] tracking-wide text-white/45">#{tag}</span>)}</div><span className="shrink-0 text-[10px] font-bold text-[#00e5ff]">{record.understandingLevel}%</span></div></button>)}</div> : <div className="flex min-h-56 flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-6 text-center"><p className="text-sm text-white/55">{moonRecords.length ? '검색 결과가 없습니다.' : '기록이 없습니다.'}</p><button onClick={() => { setSearchQuery(''); setActiveTag(null); if (moonRecords.length === 0) startNewEntry(); }} className="mt-4 text-[11px] font-bold tracking-widest text-[#00e5ff] hover:text-white">{moonRecords.length ? '필터 초기화' : '+ 기록 만들기'}</button></div>}
                      </section>
                      <aside className="h-fit rounded-2xl border border-white/10 bg-black/25 p-5 xl:sticky xl:top-4"><p className="text-[10px] font-bold tracking-[0.22em] text-white/35 uppercase">빠른 기록</p><button onClick={startNewEntry} className="mt-4 w-full rounded-xl border border-[#00e5ff]/35 bg-[#00e5ff]/10 px-4 py-3 text-[10px] font-bold tracking-widest text-[#00e5ff] transition-colors hover:bg-[#00e5ff] hover:text-black">기록 작성하기</button></aside>
                    </div>
                  </section>

                  <div className="hidden">
                  {/* Moon Header */}
                  <div className="mb-12 flex flex-col md:flex-row justify-between md:items-end gap-6">
                    <div>
                      <h1 className="text-white text-6xl font-light tracking-tight mb-4">{currentMoon.name}</h1>
                      <p className="text-[#00e5ff]/70 text-sm tracking-[0.2em] uppercase font-bold">
                        {moonRecords.length} ARCHIVES • AVG INTEGRITY {avgUnderstanding}%
                      </p>
                    </div>
                    <div className="flex gap-4 relative z-50">
                      <button
                        onClick={(e) => { e.stopPropagation(); setShowEditMoon(true); }}
                        className="px-6 py-2 rounded-full border border-white/20 text-white/60 hover:text-white hover:bg-white/10 transition-colors text-[10px] font-bold tracking-widest relative z-50 pointer-events-auto">
                        EDIT NODE
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); if (moonRecords.length > 0) setShowDeleteConfirm(true); else void handleDeleteMoon().catch(cause => setOperationError(requestErrorMessage(cause, '위성을 삭제하지 못했습니다. 백엔드 연결을 확인해 주세요.'))); }}
                        className="px-6 py-2 rounded-full border border-red-500/30 text-red-400 hover:text-white hover:bg-red-500/20 transition-colors text-[10px] font-bold tracking-widest relative z-50 pointer-events-auto">
                        DESTROY
                      </button>
                    </div>
                  </div>

                  {/* AI Learning Action Bar */}
                  <div className="flex flex-col sm:flex-row gap-4 mb-12 relative z-40 w-full">
                    <button
                      onClick={(e) => { e.stopPropagation(); setIsIngestModalOpen(true); }}
                      onPointerDown={(e) => { e.stopPropagation(); setIsIngestModalOpen(true); }}
                      className="flex-1 py-5 rounded-[24px] bg-gradient-to-r from-blue-500/10 to-purple-500/10 border border-blue-400/20 text-blue-300 hover:text-white hover:border-blue-400/50 hover:from-blue-500/20 hover:to-purple-500/20 transition-all font-bold tracking-[0.2em] text-[11px] pointer-events-auto flex items-center justify-center gap-3 shadow-[0_0_20px_rgba(59,130,246,0.1)] hover:shadow-[0_0_30px_rgba(59,130,246,0.2)]">
                      INGEST PAPER
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); setAlienEncounterRecordId(null); setAlienEncounterMoonId(selectedMoonId); }}
                      onPointerDown={(e) => { e.stopPropagation(); setAlienEncounterRecordId(null); setAlienEncounterMoonId(selectedMoonId); }}
                      className="flex-1 py-5 rounded-[24px] bg-gradient-to-r from-red-500/10 to-orange-500/10 border border-red-400/20 text-red-300 hover:text-white hover:border-red-400/50 hover:from-red-500/20 hover:to-orange-500/20 transition-all font-bold tracking-[0.2em] text-[11px] pointer-events-auto flex items-center justify-center gap-3 shadow-[0_0_20px_rgba(239,68,68,0.1)] hover:shadow-[0_0_30px_rgba(239,68,68,0.2)]">
                      DEFEND NODE
                    </button>
                  </div>

                  {/* Quick Dump */}
                  <div className="mb-16 w-full">
                     <div className="relative bg-black/40 border border-white/10 rounded-[32px] p-8 backdrop-blur-md focus-within:border-[#00e5ff]/50 transition-colors shadow-2xl">
                        <textarea
                           className="w-full bg-transparent text-white/80 text-xl font-light outline-none resize-none placeholder:text-white/20"
                           placeholder="머릿속에 떠오른 생각을 바로 기록하세요..."
                           rows={2}
                           onKeyDown={(e) => {
                             if (e.key === 'Enter' && !e.shiftKey) {
                               e.preventDefault();
                               if (e.currentTarget.value.trim()) {
                                  const input = e.currentTarget;
                                  const content = input.value;
                                  void runMutation(() => addKnowledgeRecord({
                                    moonId: selectedMoonId,
                                    title: new Date().toLocaleDateString() + ' 단상',
                                    summary: '',
                                    content,
                                    tags: [],
                                    understandingLevel: 50
                                  }), () => { input.value = ''; }, '빠른 기록을 저장하지 못했습니다. 다시 시도해 주세요.');
                               }
                             }
                           }}
                        />
                        <div className="flex justify-between items-center mt-6 border-t border-white/5 pt-6">
                           <span className="text-white/30 text-sm">Enter를 눌러 빠른 기록 완료</span>
                           <button
                             onClick={(e) => { e.stopPropagation(); startNewEntry(); }}
                             onPointerDown={(e) => { e.stopPropagation(); startNewEntry(); }}
                             className="px-10 py-4 bg-[#00e5ff] text-black font-bold text-[12px] tracking-widest rounded-full hover:bg-white shadow-[0_0_20px_rgba(0,229,255,0.4)] transition-all pointer-events-auto relative z-50">
                             + DEEP ARCHIVE
                           </button>
                        </div>
                     </div>
                  </div>

                  {/* Masonry Grid Timeline */}
                  {moonRecords.length > 0 ? (
                    <div className="columns-1 sm:columns-2 lg:columns-3 xl:columns-4 2xl:columns-5 gap-8 space-y-8 mb-20 w-full">
                      {moonRecords.map(record => (
                        <div key={record.id} className="break-inside-avoid bg-white/5 border border-white/5 hover:border-[#00e5ff]/30 rounded-3xl p-8 backdrop-blur-md transition-all shadow-lg hover:shadow-[0_10px_30px_rgba(0,229,255,0.1)] group cursor-pointer" onClick={() => {
                            setSelectedRecordId(record.id);
                            setIsAddingNew(false);
                            setIsEditing(false);
                        }}>
                              <div className="flex justify-between items-start mb-4">
                                <h3 className="text-white text-2xl font-light leading-tight">{record.title}</h3>
                                <span className="text-white/30 text-xs font-mono shrink-0 ml-4 pt-1">{new Date(record.createdAt).toLocaleDateString()}</span>
                              </div>
                              {record.summary && (
                                <p className="text-[#00e5ff]/80 text-sm mb-4 border-l-2 border-[#00e5ff]/50 pl-3">{record.summary}</p>
                              )}
                              <div className="text-white/50 text-sm font-light line-clamp-6 leading-relaxed" dangerouslySetInnerHTML={{ __html: sanitizeHtml(record.content) }} />

                              {record.tags.length > 0 && (
                                <div className="flex flex-wrap gap-2 mt-6">
                                  {record.tags.map(t => <span key={t} className="px-2.5 py-1 bg-white/5 rounded-md text-white/40 text-[10px] tracking-widest">#{t}</span>)}
                                </div>
                              )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center py-20 text-white/20">
                      <span className="text-6xl mb-6">📝</span>
                      <p className="text-sm tracking-widest uppercase">아직 기록된 아카이브가 없습니다.</p>
                    </div>
                  )}

                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {showDrawingPad && (
        <DrawingPadModal onInsert={insertSketch} onCancel={() => setShowDrawingPad(false)} />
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

      {showDeleteConfirm && (
        <ConfirmModal
          title="지식 노드 삭제 경고"
          message={`이 지식 노드를 파괴하면 안에 포함된 ${moonRecords.length}개의 아카이브 기록이 영구적으로 손실됩니다. 정말로 삭제하시겠습니까?`}
          confirmText="DESTROY NODE"
          cancelText="ABORT"
          isDestructive={true}
          onConfirm={handleDeleteMoon}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}

      {isIngestModalOpen && (
        <IngestPaperModal
          moonId={currentMoon.id}
          onClose={() => setIsIngestModalOpen(false)}
        />
      )}
    </div>
  );
};

