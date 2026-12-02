import { useState, useRef } from 'react';
import { useAppStore } from '../store/appStore';
import { ApiRequestError, readApiResponse, requestErrorMessage } from '../utils/apiError';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

interface Props {
  moonId: string;
  onClose: () => void;
}

export const IngestPaperModal = ({ moonId, onClose }: Props) => {
  const [file, setFile] = useState<File | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState('');
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const profileId = useAppStore(s => s.profileId);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || isProcessing) return;
    if (!profileId) {
      setError('프로필을 선택한 뒤 다시 시도해 주세요.');
      return;
    }
    setError('');
    setIsProcessing(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const API_BASE = 'http://localhost:8001/api';
      const res = await fetch(`${API_BASE}/records/ingest_file/${moonId}`, {
        method: 'POST',
        body: formData,
        headers: { 'X-Profile-Id': profileId ?? '' }
      });
      const data = await readApiResponse<unknown>(res, '논문 분석에 실패했습니다. 다시 시도해 주세요.');
      if (!Array.isArray(data) || data.length === 0) {
        throw new ApiRequestError('분석된 카드가 저장되지 않았습니다. 다시 시도해 주세요.');
      }
      await fetchRecords();
      onClose();
    } catch (err) {
      console.error(err);
      setError(requestErrorMessage(err, '논문을 분석할 수 없습니다. 백엔드와 AI 서버 연결을 확인해 주세요.'));
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center pointer-events-auto bg-black/80 backdrop-blur-sm" onMouseDown={onClose}>
      <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(0,229,255,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(0,229,255,0.02)_1px,transparent_1px)] bg-[length:40px_40px]" />

      <form
        onSubmit={handleSubmit}
        onMouseDown={e => e.stopPropagation()}
        className="w-[800px] max-w-[90vw] bg-space-panel/90 border border-blue-500/30 shadow-[0_0_50px_rgba(59,130,246,0.1)] p-8 relative overflow-hidden backdrop-blur-xl rounded-3xl"
      >
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-blue-500 to-purple-500 shadow-[0_0_15px_rgba(59,130,246,0.5)]" />

        <div className="flex justify-between items-center mb-6">
          <div className="flex items-center gap-4">
            <span className="w-3 h-3 rounded-full animate-pulse bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,1)]" />
            <h2 className="text-xl tracking-[0.2em] uppercase text-blue-400 font-light">
              INGEST PAPER SOURCE
            </h2>
          </div>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onClose(); }}
            onPointerDown={(e) => { e.stopPropagation(); onClose(); }}
            className="w-8 h-8 flex items-center justify-center rounded-full text-white/40 hover:text-white hover:bg-white/10 transition-all cursor-pointer pointer-events-auto"
          >
            ✕
          </button>
        </div>

        <p className="text-white/60 text-sm mb-6 font-light tracking-wide">
          분석할 PDF 논문 파일을 업로드하세요. AI가 핵심 내용을 파악하고 학습 가능한 위성 카드(Archive)들로 자동 분해합니다.
        </p>
        <p className="text-white/40 text-xs mb-4">PDF 파일만 지원하며 최대 크기는 10MB입니다.</p>

        <div
          className="w-full h-[250px] border-2 border-dashed border-white/20 rounded-xl flex flex-col items-center justify-center cursor-pointer hover:border-blue-500/50 hover:bg-blue-500/5 transition-all mb-8"
          onClick={() => fileInputRef.current?.click()}
        >
          <input
            type="file"
            ref={fileInputRef}
            className="hidden"
            accept=".pdf"
            onChange={(e) => {
              const selectedFile = e.target.files?.[0];
              if (!selectedFile) return;
              if (!selectedFile.name.toLowerCase().endsWith('.pdf')) {
                setFile(null);
                setError('PDF 파일을 선택해 주세요.');
              } else if (selectedFile.size > MAX_UPLOAD_BYTES) {
                setFile(null);
                setError('PDF 파일은 10MB 이하만 업로드할 수 있습니다.');
              } else {
                setFile(selectedFile);
                setError('');
              }
            }}
          />
          {file ? (
            <div className="text-center">
              <p className="text-blue-400 text-lg mb-2 font-bold">{file.name}</p>
              <p className="text-white/40 text-sm">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
            </div>
          ) : (
            <div className="text-center">
              <span className="text-4xl block mb-4 opacity-50">📁</span>
              <p className="text-white/60 text-lg font-light tracking-widest">CLICK TO UPLOAD PDF</p>
            </div>
          )}
        </div>

        {error && <p role="alert" className="mb-5 rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</p>}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isProcessing || !file}
            className={`px-8 py-3 text-xs tracking-widest font-bold transition-all border relative z-50 pointer-events-auto rounded-xl
              ${isProcessing || !file
                ? 'bg-blue-500/5 border-blue-500/20 text-blue-500/50 cursor-not-allowed'
                : 'bg-gradient-to-r from-blue-500/20 to-purple-500/20 border-blue-500/50 text-blue-300 hover:from-blue-500 hover:to-purple-500 hover:text-white shadow-[0_0_20px_rgba(59,130,246,0.3)] hover:shadow-[0_0_30px_rgba(59,130,246,0.6)]'
              }`}
          >
            {isProcessing ? 'ANALYZING PDF...' : 'BEGIN INGESTION'}
          </button>
        </div>
      </form>
    </div>
  );
};
