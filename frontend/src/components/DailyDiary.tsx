import { useState, useRef, useEffect } from 'react';
import { useAppStore } from '../store/appStore';

export const DailyDiary = () => {
  const isDiaryOpen = useAppStore(s => s.isDiaryOpen);
  const setDiaryOpen = useAppStore(s => s.setDiaryOpen);
  const logs = useAppStore(s => s.logs) || [];
  const addLog = useAppStore(s => s.addLog);
  const updateLog = useAppStore(s => s.updateLog);
  const deleteLog = useAppStore(s => s.deleteLog);

  const [title, setTitle] = useState('');
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);

  const editorRef = useRef<HTMLDivElement>(null);

  if (!isDiaryOpen) return null;

  const handleTransmit = () => {
    const editorContent = editorRef.current?.innerHTML || '';
    if (title.trim() || editorContent.trim()) {
      if (isEditing && selectedLogId) {
        updateLog(selectedLogId, title, editorContent);
        setIsEditing(false);
      } else {
        addLog(title, editorContent);
        setTitle('');
        if (editorRef.current) {
          editorRef.current.innerHTML = '';
        }
      }
    }
  };

  const selectedLog = logs.find(l => l.id === selectedLogId);

  const execCommand = (command: string, value: string | undefined = undefined) => {
    document.execCommand(command, false, value);
    editorRef.current?.focus();
  };

  const handleDelete = () => {
    if (selectedLogId) {
      deleteLog(selectedLogId);
      setSelectedLogId(null);
      setIsEditing(false);
    }
  };

  const startEdit = () => {
    if (selectedLog) {
      setTitle(selectedLog.title || '');
      setIsEditing(true);
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerHTML = selectedLog.content;
          editorRef.current.focus();
        }
      }, 0);
    }
  };

  return (
    <div className="fixed inset-0 z-[500] flex items-center justify-center pointer-events-auto bg-black/90 backdrop-blur-xl w-screen h-screen">

      {/* 렌즈 왜곡 배경 */}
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
            <h2 className="text-2xl font-light text-white tracking-[0.3em] uppercase">CAPTAIN'S LOG</h2>
            <div className="h-6 w-[1px] bg-hologram-cyan/30 mx-2" />
          </div>
          <button
            onClick={() => setDiaryOpen(false)}
            className="text-hologram-cyan/70 hover:text-white  tracking-widest transition px-6 py-2 border border-hologram-cyan/40 bg-hologram-cyan/10 hover:bg-hologram-cyan/30 hover:shadow-hologram-glow cursor-pointer z-50 flex items-center gap-2"
          >
            <span className="text-xl">✕</span> CLOSE TERMINAL
          </button>
        </div>

        {/* 메인 레이아웃 */}
        <div className="flex-1 flex overflow-hidden z-10 relative">

          {/* 좌측 패널 (목록) */}
          <div className="w-72 border-r border-hologram-cyan/20 flex flex-col bg-space-panel/60">
            <div className="flex-1 overflow-y-auto custom-scrollbar p-4 flex flex-col gap-2">
              <button
                onClick={() => {
                  setSelectedLogId(null);
                  setIsEditing(false);
                  setTitle('');
                  if (editorRef.current) editorRef.current.innerHTML = '';
                }}
                className={`text-left p-4  text-xs tracking-widest transition-all ${!selectedLogId ? 'border-l-2 border-hologram-cyan bg-hologram-cyan/10 text-white' : 'border-l-2 border-transparent text-white/40 hover:bg-white/5'}`}
              >
                [ NEW ENTRY ]
              </button>
              {logs.map(log => (
                <button
                  key={log.id}
                  onClick={() => {
                    setSelectedLogId(log.id);
                    setIsEditing(false);
                  }}
                  className={`text-left p-4  text-xs tracking-widest transition-all ${selectedLogId === log.id ? 'border-l-2 border-hologram-cyan bg-hologram-cyan/10 text-hologram-cyan' : 'border-l-2 border-transparent text-white/40 hover:bg-white/5'}`}
                >
                  <div className="font-bold mb-1 truncate">{log.title || 'NO TITLE'}</div>
                  <div className="text-[10px] opacity-60">{new Date(log.date).toLocaleDateString()}</div>
                </button>
              ))}
            </div>
          </div>

          {/* 우측 패널 (에디터/뷰어) */}
          <div className="flex-1 flex flex-col relative group">
            {/* 에디터 배경 그리드 장식 */}
            <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(0,229,255,0.02)_1px,transparent_1px)] bg-[length:100%_2rem]" />

            {selectedLog && !isEditing ? (
              <div className="absolute inset-0 p-10 overflow-y-auto custom-scrollbar z-10 flex flex-col">
                <div className="flex justify-between items-start mb-4 border-b border-hologram-cyan/20 pb-4">
                  <h3 className="text-white text-3xl font-light tracking-[0.2em] ">
                    {selectedLog.title || 'NO TITLE'}
                  </h3>
                  <div className="flex gap-2">
                    <button onClick={startEdit} className="px-6 py-2 bg-hologram-cyan/10 border border-hologram-cyan/40 text-hologram-cyan hover:bg-hologram-cyan hover:text-black transition-all  text-xs tracking-widest">
                      EDIT
                    </button>
                    <button onClick={handleDelete} className="px-6 py-2 bg-red-500/10 border border-red-500/40 text-red-500 hover:bg-red-500 hover:text-black transition-all  text-xs tracking-widest">
                      DELETE
                    </button>
                  </div>
                </div>
                <div className="text-hologram-cyan/50  text-sm mb-8">
                  RECORDED : {new Date(selectedLog.date).toLocaleString()}
                </div>
                <div
                  className=" text-white/90 text-base leading-loose tracking-wide overflow-hidden break-words"
                  dangerouslySetInnerHTML={{ __html: selectedLog.content }}
                />
              </div>
            ) : (
              <>
                {/* 제목 입력 영역 */}
                <div className="px-10 py-6 border-b border-hologram-cyan/10 bg-black/20 z-20 relative">
                  <input
                    type="text"
                    placeholder="일지 제목을 입력하세요..."
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    className="w-full bg-transparent text-3xl font-light text-white outline-none placeholder:text-hologram-cyan/30  tracking-wide"
                  />
                </div>

                {/* 툴바 */}
                <div className="flex items-center gap-2 px-10 py-3 border-b border-hologram-cyan/10 bg-hologram-cyan/5 z-20 relative">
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
                <div className="flex-1 overflow-y-auto custom-scrollbar relative z-10 p-10">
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

                {/* 푸터 액션 바 */}
                <div className="p-4 px-6 border-t border-hologram-cyan/20 flex justify-end items-center bg-space-panel/80 z-20 relative">
                  <button
                    className="px-10 py-3 bg-hologram-cyan/10 border border-hologram-cyan text-hologram-cyan hover:bg-hologram-cyan hover:text-black  tracking-[0.3em] text-sm font-bold transition-all shadow-hologram-glow [clip-path:polygon(10%_0,100%_0,100%_100%,0%_100%)]"
                    onClick={handleTransmit}
                  >
                    {isEditing ? 'UPDATE RECORD' : 'SAVE RECORD'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
