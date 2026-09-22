import { useState, useRef } from 'react';
import { useAppStore } from '../store/appStore';
import { AddSubjectModal } from './AddSubjectModal';
import { ConfirmModal } from './ConfirmModal';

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

  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  const [showEditMoon, setShowEditMoon] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);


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

  const moonRecords = allRecords.filter(r => r.moonId === selectedMoonId);
  const selectedRecord = moonRecords.find(r => r.id === selectedRecordId);

  const avgUnderstanding = moonRecords.length > 0
    ? Math.round(moonRecords.reduce((sum, r) => sum + r.understandingLevel, 0) / moonRecords.length)
    : 0;

  const startNewEntry = () => {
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
    if (selectedRecord) {
      setTitle(selectedRecord.title);
      setSummary(selectedRecord.summary);
      setTags(selectedRecord.tags);
      setUnderstandingLevel(selectedRecord.understandingLevel);
      setIsEditing(true);
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerHTML = selectedRecord.content;
          editorRef.current.focus();
        }
      }, 0);
    }
  };

  const handleSave = () => {
    const content = editorRef.current?.innerHTML || '';
    if (!title.trim() && !content.trim()) return;

    if (isEditing && selectedRecordId) {
      updateKnowledgeRecord(selectedRecordId, {
        title,
        summary,
        content,
        tags,
        understandingLevel
      });
      setIsEditing(false);
    } else {
      addKnowledgeRecord({
        moonId: selectedMoonId,
        title: title || 'Untitled Node',
        summary,
        content,
        tags,
        understandingLevel
      });
      setIsAddingNew(false);
      setSelectedRecordId(null);
    }
  };

  const handleDelete = () => {
    if (selectedRecordId) {
      deleteKnowledgeRecord(selectedRecordId);
      setIsAddingNew(false);
      setSelectedRecordId(null);
    }
  };

  const handleDeleteMoon = () => {
    if (parentPlanet) {
      deleteMoon(parentPlanet.id, currentMoon.id);
      setSelectedMoonId(null);
    }
  };

  const addTag = () => {
    if (tagInput.trim() && !tags.includes(tagInput.trim())) {
      setTags([...tags, tagInput.trim()]);
    }
    setTagInput('');
  };

  const removeTag = (tagToRemove: string) => {
    setTags(tags.filter(t => t !== tagToRemove));
  };

  const execCommand = (command: string, value: string | undefined = undefined) => {
    document.execCommand(command, false, value);
    editorRef.current?.focus();
  };

  return (
    <div className="fixed inset-0 z-[500] flex items-center justify-center pointer-events-auto bg-black/90 backdrop-blur-xl w-screen h-screen">

      {/* 렌즈 왜곡 및 스캔라인 배경 */}
      <div className="absolute inset-0 pointer-events-none z-40 bg-[linear-gradient(rgba(0,229,255,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(0,229,255,0.03)_1px,transparent_1px)] bg-[length:40px_4px,40px_100%] opacity-60 mix-blend-screen" />

      <div className="w-full h-full bg-space-panel/95 border-x border-hologram-cyan/30 shadow-[inset_0_0_100px_rgba(0,229,255,0.05)] flex flex-col relative">

        {/* 관제화면 스타일 테두리 장식 */}
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-hologram-cyan/50 to-transparent" />
        <div className="absolute bottom-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-hologram-cyan/50 to-transparent" />
        <div className="absolute top-0 left-0 w-32 h-32 border-t-4 border-l-4 border-hologram-cyan/70 m-4 pointer-events-none" />
        <div className="absolute bottom-0 right-0 w-32 h-32 border-b-4 border-r-4 border-hologram-cyan/70 m-4 pointer-events-none" />

        {/* 헤더 바 */}
        <div className="flex justify-between items-center p-6 bg-hologram-cyan/5 border-b border-hologram-cyan/20 z-10 relative">
          <div className="flex items-center gap-4">
            <span className="w-3 h-3 bg-hologram-cyan rounded-full animate-pulse shadow-hologram-glow" />
            <h2 className="text-2xl font-light text-white tracking-[0.3em] uppercase">
              DATA NODE : {currentMoon.name}
            </h2>
            <div className="h-6 w-[1px] bg-hologram-cyan/30 mx-2" />
          </div>
          <button
            onClick={() => setSelectedMoonId(null)}
            className="text-hologram-cyan/70 hover:text-white  tracking-widest transition px-6 py-2 border border-hologram-cyan/40 bg-hologram-cyan/10 hover:bg-hologram-cyan/30 hover:shadow-hologram-glow cursor-pointer z-50 flex items-center gap-2"
          >
            <span className="text-xl">✕</span> CLOSE NODE
          </button>
        </div>

        {/* 3-Pane 메인 레이아웃 */}
        <div className="flex-1 flex overflow-hidden z-10 relative">

          {/* 1. Left Sidebar (Record List) */}
          <div className="w-64 border-r border-hologram-cyan/20 bg-space-panel/60 flex flex-col">
            <div className="flex-1 overflow-y-auto custom-scrollbar p-4 flex flex-col gap-2">
              <button
                onClick={() => {
                  setSelectedRecordId(null);
                  setIsAddingNew(false);
                  setIsEditing(false);
                }}
                className={`text-left p-4  text-xs tracking-widest transition-all ${!selectedRecordId && !isAddingNew ? 'border-l-2 border-hologram-cyan bg-hologram-cyan/10 text-white' : 'border-l-2 border-transparent text-white/40 hover:bg-white/5'}`}
              >
                [ NODE DASHBOARD ]
              </button>
              <button
                onClick={startNewEntry}
                className={`text-left p-4  text-xs tracking-widest transition-all ${isAddingNew ? 'border-l-2 border-hologram-cyan bg-hologram-cyan/10 text-white' : 'border-l-2 border-transparent text-white/40 hover:bg-white/5'}`}
              >
                + NEW ARCHIVE
              </button>
              {moonRecords.map(record => (
                <button
                  key={record.id}
                  onClick={() => {
                    setSelectedRecordId(record.id);
                    setIsAddingNew(false);
                    setIsEditing(false);
                  }}
                  className={`text-left p-4  text-xs tracking-widest transition-all ${selectedRecordId === record.id ? 'border-l-2 border-hologram-cyan bg-hologram-cyan/10 text-hologram-cyan' : 'border-l-2 border-transparent text-white/40 hover:bg-white/5'}`}
                >
                  <div className="font-bold mb-1 truncate">{record.title}</div>
                  <div className="text-[10px] opacity-60 truncate">{record.summary || 'No summary'}</div>
                </button>
              ))}
            </div>
          </div>

          {/* 2. Main Editor/Viewer Area */}
          <div className="flex-1 flex flex-col relative group border-r border-hologram-cyan/20">
            {/* 배경 그리드 장식 */}
            <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(0,229,255,0.02)_1px,transparent_1px)] bg-[length:100%_2rem]" />

            {selectedRecord && !isEditing ? (
              <div className="absolute inset-0 p-10 overflow-y-auto custom-scrollbar z-10 flex flex-col">
                <div className="flex justify-between items-start mb-4 border-b border-hologram-cyan/20 pb-4">
                  <h3 className="text-white text-3xl font-light tracking-[0.2em] ">
                    {selectedRecord.title}
                  </h3>
                  <div className="flex gap-2">
                    {selectedRecord.reviewStage !== undefined && selectedRecord.reviewStage < 4 && (
                      <button onClick={() => updateKnowledgeRecord(selectedRecord.id, { reviewStage: (selectedRecord.reviewStage || 0) + 1 })} className="px-6 py-2 bg-purple-500/10 border border-purple-500/40 text-purple-400 hover:bg-purple-500 hover:text-white transition-all  text-xs tracking-widest">
                        MARK REVIEWED
                      </button>
                    )}
                    <button onClick={startEdit} className="px-6 py-2 bg-hologram-cyan/10 border border-hologram-cyan/40 text-hologram-cyan hover:bg-hologram-cyan hover:text-black transition-all  text-xs tracking-widest">
                      EDIT
                    </button>
                    <button onClick={handleDelete} className="px-6 py-2 bg-red-500/10 border border-red-500/40 text-red-500 hover:bg-red-500 hover:text-black transition-all  text-xs tracking-widest">
                      DELETE
                    </button>
                  </div>
                </div>

                {selectedRecord.summary && (
                  <div className="p-4 mb-6 bg-hologram-cyan/5 border-l-2 border-hologram-cyan/50 text-hologram-cyan/90  text-sm leading-relaxed">
                    <span className="text-hologram-cyan/50 text-xs block mb-1">TL;DR</span>
                    {selectedRecord.summary}
                  </div>
                )}

                <div
                  className=" text-white/90 text-base leading-loose tracking-wide overflow-hidden break-words"
                  dangerouslySetInnerHTML={{ __html: selectedRecord.content }}
                />
              </div>
            ) : isAddingNew || isEditing ? (
              <div className="absolute inset-0 flex flex-col z-10">
                {/* 제목 및 요약 입력 영역 */}
                <div className="px-10 py-6 border-b border-hologram-cyan/10 bg-black/20 shrink-0">
                  <input
                    type="text"
                    placeholder="지식 노드 제목..."
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    className="w-full bg-transparent text-3xl font-light text-white outline-none placeholder:text-hologram-cyan/30  tracking-wide mb-4"
                  />
                  <input
                    type="text"
                    placeholder="한 줄 요약 (TL;DR)..."
                    value={summary}
                    onChange={e => setSummary(e.target.value)}
                    className="w-full bg-hologram-cyan/5 border border-hologram-cyan/20 px-4 py-2 text-hologram-cyan outline-none placeholder:text-hologram-cyan/30  text-sm focus:border-hologram-cyan/50 transition-colors"
                  />
                </div>

                {/* 툴바 */}
                <div className="flex items-center gap-2 px-10 py-3 border-b border-hologram-cyan/10 bg-hologram-cyan/5 shrink-0">
                  <button onMouseDown={(e) => { e.preventDefault(); execCommand('bold'); }} className="p-2 hover:bg-hologram-cyan/20 text-hologram-cyan/70 hover:text-hologram-cyan transition-colors" title="Bold">
                    <b className="font-serif">B</b>
                  </button>
                  <button onMouseDown={(e) => { e.preventDefault(); execCommand('italic'); }} className="p-2 hover:bg-hologram-cyan/20 text-hologram-cyan/70 hover:text-hologram-cyan transition-colors" title="Italic">
                    <i className="font-serif">I</i>
                  </button>
                  <button onMouseDown={(e) => { e.preventDefault(); execCommand('underline'); }} className="p-2 hover:bg-hologram-cyan/20 text-hologram-cyan/70 hover:text-hologram-cyan transition-colors" title="Underline">
                    <u className="font-serif">U</u>
                  </button>
                  <div className="w-[1px] h-4 bg-hologram-cyan/30 mx-2" />
                  <select onChange={(e) => execCommand('fontSize', e.target.value)} className="bg-transparent border border-hologram-cyan/30 text-hologram-cyan/70 text-sm px-2 py-1 outline-none focus:border-hologram-cyan">
                    <option value="3">보통 크기</option>
                    <option value="5">큰 글씨</option>
                    <option value="7">매우 큰 글씨</option>
                  </select>
                  <div className="w-[1px] h-4 bg-hologram-cyan/30 mx-2" />
                  <input
                    type="color"
                    onChange={(e) => execCommand('foreColor', e.target.value)}
                    className="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer"
                    title="글자 색상"
                  />
                </div>

                {/* 컨텐트에디터 영역 */}
                <div className="flex-1 overflow-y-auto custom-scrollbar p-10">
                  <div
                    ref={editorRef}
                    contentEditable
                    suppressContentEditableWarning
                    className="min-h-full w-full outline-none text-white/90  text-base leading-loose tracking-wide"
                    style={{ wordBreak: 'break-word' }}
                    onFocus={(e) => {
                      if (e.currentTarget.innerHTML === '') {
                        e.currentTarget.innerHTML = '<p><br></p>';
                      }
                    }}
                  >
                  </div>
                </div>
              </div>
            ) : (
              // 3. Moon Status Dashboard (Default View)
              <div className="absolute inset-0 flex flex-col items-center justify-center z-10 p-10 bg-space-panel/30">
                <div className="max-w-md w-full">
                  <div className="text-center mb-10">
                    <div className="w-16 h-16 rounded-full mx-auto mb-6 flex items-center justify-center" style={{ backgroundColor: `${currentMoon.color}20`, border: `1px solid ${currentMoon.color}` }}>
                      <span className="text-3xl">📡</span>
                    </div>
                    <h3 className="text-white text-3xl font-light tracking-[0.2em]  mb-2 uppercase">
                      {currentMoon.name}
                    </h3>
                    <p className="text-hologram-cyan/50  text-xs tracking-widest">
                      SYSTEM METRICS & CONTROL
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-4 mb-10">
                    <div className="bg-black/40 border border-hologram-cyan/20 p-6 text-center">
                      <p className="text-hologram-cyan/50 text-xs  tracking-widest mb-2">TOTAL ARCHIVES</p>
                      <p className="text-4xl font-light text-white">{moonRecords.length}</p>
                    </div>
                    <div className="bg-black/40 border border-hologram-cyan/20 p-6 text-center">
                      <p className="text-hologram-cyan/50 text-xs  tracking-widest mb-2">AVG INTEGRITY</p>
                      <p className="text-4xl font-light text-hologram-cyan">{avgUnderstanding}<span className="text-sm">%</span></p>
                    </div>
                  </div>

                  <div className="flex gap-4">
                    <button
                      onClick={() => setShowEditMoon(true)}
                      className="flex-1 py-3 bg-white/5 border border-white/20 text-white/80 hover:bg-white/20 hover:text-white transition-all  text-sm tracking-widest"
                    >
                      EDIT NODE
                    </button>
                    <button
                      onClick={() => {
                        if (moonRecords.length > 0) {
                          setShowDeleteConfirm(true);
                        } else {
                          handleDeleteMoon();
                        }
                      }}
                      className="flex-1 py-3 bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500 hover:text-black transition-all  text-sm tracking-widest"
                    >
                      DESTROY NODE
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Right Sidebar (Metadata) */}
          <div className="w-80 bg-space-panel/40 p-6 flex flex-col gap-8 overflow-y-auto custom-scrollbar">

            {/* TAGS */}
            <div>
              <h3 className="text-hologram-cyan/50  text-xs tracking-widest mb-3">KEYWORDS / TAGS</h3>
              {(!selectedRecord && (isAddingNew || isEditing)) ? (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap gap-2 mb-2">
                    {tags.map(t => (
                      <span key={t} className="px-2 py-1 bg-hologram-cyan/10 border border-hologram-cyan/30 text-hologram-cyan  text-[10px] flex items-center gap-2">
                        #{t}
                        <button onClick={() => removeTag(t)} className="text-hologram-cyan/50 hover:text-white">✕</button>
                      </span>
                    ))}
                  </div>
                  <input
                    type="text"
                    placeholder="태그 입력 후 Enter..."
                    value={tagInput}
                    onChange={e => setTagInput(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addTag()}
                    className="bg-black/40 border border-hologram-cyan/20 p-2 text-xs  text-white outline-none focus:border-hologram-cyan/50"
                  />
                </div>
              ) : selectedRecord ? (
                <div className="flex flex-wrap gap-2">
                  {selectedRecord.tags.length > 0 ? selectedRecord.tags.map(t => (
                    <span key={t} className="px-2 py-1 bg-white/5 border border-white/10 text-white/60  text-[10px] tracking-widest">
                      #{t}
                    </span>
                  )) : (
                    <span className="text-white/30 text-xs ">No tags attached.</span>
                  )}
                </div>
              ) : (
                <div className="text-white/30 text-xs ">Select an archive to view tags.</div>
              )}
            </div>

            {/* UNDERSTANDING LEVEL */}
            <div>
              <h3 className="text-hologram-cyan/50  text-xs tracking-widest mb-3">UNDERSTANDING INTEGRITY</h3>
              {(!selectedRecord && isAddingNew || isEditing) ? (
                <div className="flex flex-col gap-2">
                  <div className="flex justify-between text-hologram-cyan  text-[10px]">
                    <span>LOW</span>
                    <span>{understandingLevel}%</span>
                    <span>HIGH</span>
                  </div>
                  <input
                    type="range"
                    min="0" max="100"
                    value={understandingLevel}
                    onChange={e => setUnderstandingLevel(parseInt(e.target.value))}
                    className="w-full h-1 bg-hologram-cyan/20 appearance-none cursor-pointer outline-none slider-thumb-cyan"
                  />
                </div>
              ) : selectedRecord ? (
                <div className="p-4 border border-hologram-cyan/20 bg-hologram-cyan/5">
                  <div className="w-full h-2 bg-hologram-cyan/20 overflow-hidden mb-2">
                    <div
                      className="h-full bg-hologram-cyan shadow-hologram-glow transition-all duration-1000"
                      style={{ width: `${selectedRecord.understandingLevel}%` }}
                    />
                  </div>
                  <p className="text-right text-hologram-cyan  text-[10px]">{selectedRecord.understandingLevel}% INTEGRITY</p>
                </div>
              ) : (
                <div className="p-4 border border-hologram-cyan/20 bg-hologram-cyan/5">
                  <div className="w-full h-2 bg-hologram-cyan/20 overflow-hidden mb-2">
                    <div
                      className="h-full bg-hologram-cyan shadow-hologram-glow transition-all duration-1000"
                      style={{ width: `${avgUnderstanding}%` }}
                    />
                  </div>
                  <p className="text-right text-hologram-cyan  text-[10px]">AVG {avgUnderstanding}% INTEGRITY</p>
                </div>
              )}
            </div>

            {/* SYSTEM INFO */}
            <div className="mt-auto">
              <h3 className="text-hologram-cyan/50  text-xs tracking-widest mb-3">NODE METADATA</h3>
              <div className="text-white/50  text-[10px] space-y-1">
                <p>CREATED: {selectedRecord ? new Date(selectedRecord.createdAt).toLocaleString() : new Date().toLocaleString()}</p>
                <p>UPDATED: {selectedRecord ? new Date(selectedRecord.updatedAt).toLocaleString() : '-'}</p>
                <p>CLASS: LEVEL {currentMoon.difficulty}</p>
                {selectedRecord && selectedRecord.reviewStage !== undefined && (
                  <p>REVIEW STAGE: {['NONE', '10 MIN', '1 DAY', '1 WEEK', 'COMPLETED'][selectedRecord.reviewStage] || 'COMPLETED'}</p>
                )}
              </div>
            </div>

          </div>
        </div>

        {/* 푸터 액션 바 */}
        <div className="p-4 px-6 border-t border-hologram-cyan/20 flex justify-between items-center bg-space-panel z-10 relative">
          <div className="flex items-center gap-4 text-hologram-cyan/50  text-xs tracking-widest">
            <span>UPLINK STATUS: SECURE</span>
            <span className="w-1 h-1 bg-hologram-cyan rounded-full animate-pulse" />
          </div>
          {(!selectedRecord && isAddingNew || isEditing) && (
            <button
              className="px-10 py-3 bg-hologram-cyan/10 border border-hologram-cyan text-hologram-cyan hover:bg-hologram-cyan hover:text-black  tracking-[0.3em] text-sm font-bold transition-all shadow-hologram-glow [clip-path:polygon(0_0,95%_0,100%_100%,5%_100%)]"
              onClick={handleSave}
            >
              {isEditing ? 'COMMIT UPDATE' : 'COMMIT ARCHIVE'}
            </button>
          )}
        </div>
      </div>

      {showEditMoon && (
        <AddSubjectModal
          title="지식 노드(위성) 수정"
          placeholder="위성 이름"
          initialName={currentMoon.name}
          initialDifficulty={currentMoon.difficulty}
          onClose={() => setShowEditMoon(false)}
          onSubmit={(name, difficulty) => {
            if (parentPlanet) {
              updateMoon(parentPlanet.id, currentMoon.id, name, difficulty);
            }
            setShowEditMoon(false);
          }}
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
    </div>
  );
};

