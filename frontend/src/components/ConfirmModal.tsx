import React from 'react';

interface ConfirmModalProps {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  isDestructive?: boolean;
  onConfirm: () => void;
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
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center pointer-events-auto bg-black/80 backdrop-blur-sm">
      <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(0,229,255,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(0,229,255,0.02)_1px,transparent_1px)] bg-[length:40px_40px]" />

      <div className="w-[480px] bg-space-panel/90 border border-hologram-cyan/30 shadow-[0_0_50px_rgba(0,229,255,0.1)] p-8 relative overflow-hidden backdrop-blur-xl">
        {isDestructive && (
          <div className="absolute top-0 left-0 w-full h-1 bg-red-500/80 shadow-[0_0_10px_rgba(239,68,68,0.8)]" />
        )}

        <div className="flex items-center gap-4 mb-6">
          <span className={`w-3 h-3 rounded-full animate-pulse ${isDestructive ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,1)]' : 'bg-hologram-cyan shadow-hologram-glow'}`} />
          <h2 className={`text-xl  tracking-[0.2em] uppercase ${isDestructive ? 'text-red-400' : 'text-hologram-cyan'}`}>
            {title}
          </h2>
        </div>

        <div className="text-white/80  text-sm leading-relaxed mb-10 min-h-[60px] break-words">
          {message}
        </div>

        <div className="flex gap-4 justify-end">
          <button
            onClick={onCancel}
            className="px-6 py-2 bg-white/5 border border-white/20 text-white/60 hover:text-white hover:bg-white/10  text-xs tracking-widest transition-all"
          >
            {cancelText}
          </button>
          <button
            onClick={onConfirm}
            className={`px-6 py-2  text-xs tracking-widest font-bold transition-all border ${isDestructive
                ? 'bg-red-500/10 border-red-500/50 text-red-400 hover:bg-red-500 hover:text-black shadow-[0_0_15px_rgba(239,68,68,0.2)]'
                : 'bg-hologram-cyan/10 border-hologram-cyan/50 text-hologram-cyan hover:bg-hologram-cyan hover:text-black shadow-hologram-glow'
              }`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};
