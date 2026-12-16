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
  confirmText = 'CONFIRM',
  cancelText = 'CANCEL',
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
    <div className="fixed inset-0 z-[1000] flex items-center justify-center pointer-events-auto bg-black/80 backdrop-blur-sm">
      <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(var(--accent-rgb),0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(var(--accent-rgb),0.02)_1px,transparent_1px)] bg-[length:40px_40px]" />

      <div className="w-[480px] bg-space-panel/90 border border-hologram-cyan/30 shadow-[0_0_50px_rgba(var(--accent-rgb),0.1)] p-8 relative overflow-hidden backdrop-blur-xl">
        {isDestructive && (
          <div className="absolute top-0 left-0 w-full h-1 bg-danger/80 shadow-[0_0_10px_rgba(var(--danger-rgb),0.8)]" />
        )}

        <div className="flex items-center gap-4 mb-6">
          <span className={`w-3 h-3 rounded-full animate-pulse ${isDestructive ? 'bg-danger shadow-[0_0_10px_rgba(var(--danger-rgb),1)]' : 'bg-hologram-cyan shadow-hologram-glow'}`} />
          <h2 className={`text-xl  tracking-[0.2em] uppercase ${isDestructive ? 'text-danger' : 'text-hologram-cyan'}`}>
            {title}
          </h2>
        </div>

        <div className="text-white/90  text-sm leading-relaxed mb-10 min-h-[60px] break-words">
          {message}
        </div>

        {error && <p role="alert" className="mb-5 text-sm text-danger">{error}</p>}

        <div className="flex gap-4 justify-end">
          <button
            onClick={(e) => { e.stopPropagation(); onCancel(); }}
            disabled={isSubmitting}
            className="px-6 py-2 bg-white/5 border border-white/20 text-white/78 hover:text-white hover:bg-white/10 text-xs tracking-widest transition-all relative z-50 pointer-events-auto"
          >
            {cancelText}
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); void handleConfirm(); }}
            disabled={isSubmitting}
            className={`px-6 py-2 text-xs tracking-widest font-bold transition-all border relative z-50 pointer-events-auto ${isDestructive
                ? 'bg-danger/10 border-danger/50 text-danger hover:bg-danger hover:text-black shadow-[0_0_15px_rgba(var(--danger-rgb),0.2)]'
                : 'bg-hologram-cyan/10 border-hologram-cyan/50 text-hologram-cyan hover:bg-hologram-cyan hover:text-black shadow-hologram-glow'
              }`}
          >
            {isSubmitting ? '처리 중...' : confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};
