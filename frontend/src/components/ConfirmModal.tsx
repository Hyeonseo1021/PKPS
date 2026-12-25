import React, { useRef, useState } from 'react';
import { requestErrorMessage } from '../utils/apiError';

interface ConfirmModalProps {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  isDestructive?: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  title,
  message,
  confirmText = '확인',
  cancelText = '취소',
  isDestructive = true,
  onConfirm,
  onCancel
}) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submitInFlight = useRef(false);

  const handleConfirm = async () => {
    if (submitInFlight.current) return;
    submitInFlight.current = true;
    setIsSubmitting(true);
    setError('');
    try {
      await onConfirm();
    } catch (cause) {
      setError(requestErrorMessage(cause, '작업을 완료하지 못했습니다. 백엔드 연결을 확인하고 다시 시도해 주세요.'));
    } finally {
      submitInFlight.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm pointer-events-auto">
      <div role="alertdialog" aria-modal="true" aria-label={title} className="w-[min(30rem,94vw)] rounded-3xl border border-white/10 bg-[#070b16]/95 p-7 text-white shadow-2xl">
        <h2 className={`text-xl ${isDestructive ? 'text-rose-200' : 'text-white'}`}>{title}</h2>
        <div className="mt-3 min-h-[3rem] break-words leading-relaxed text-white/80">{message}</div>
        {error && <p role="alert" className="mt-4 text-sm text-rose-200">{error}</p>}
        <div className="mt-7 flex justify-end gap-2">
          <button
            onClick={(e) => { e.stopPropagation(); onCancel(); }}
            disabled={isSubmitting}
            className="rounded-xl px-4 py-2.5 text-white/70 hover:text-white disabled:opacity-40"
          >
            {cancelText}
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); void handleConfirm(); }}
            disabled={isSubmitting}
            className={`rounded-xl px-5 py-2.5 font-medium transition-colors disabled:opacity-40 ${isDestructive
              ? 'bg-rose-400/90 text-black hover:bg-rose-300'
              : 'bg-hologram-cyan text-black hover:bg-white'}`}
          >
            {isSubmitting ? '처리 중...' : confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};
