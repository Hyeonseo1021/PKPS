import { useMemo, useState } from 'react';
import { getDifficultyColor } from '../store/appStore';

interface Props {
  title: string;
  placeholder: string;
  initialName?: string;
  initialDifficulty?: number;
  onClose: () => void;
  onSubmit: (name: string, difficulty: number) => void;
}

const DIFF_LABELS = [
  { level: 1, label: 'LOW' },
  { level: 2, label: 'MID' },
  { level: 3, label: 'HIGH' },
  { level: 4, label: 'EXT' },
  { level: 5, label: 'MAX' },
];

// --- 색상 보간 유틸: getDifficultyColor(1~5)의 5개 색을 % 위치에 맞게 부드럽게 섞는다 ---
const hexToRgb = (hex: string) => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const n = parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
};

const rgbToHex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');

const mixHex = (a: string, b: string, t: number) => {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex(ca.r + (cb.r - ca.r) * t, ca.g + (cb.g - ca.g) * t, ca.b + (cb.b - ca.b) * t);
};

const colorAt = (value: number, stops: string[]) => {
  const idx = Math.min(4, Math.max(0, value - 1)); // 0~4
  const lower = Math.floor(idx);
  const upper = Math.min(4, lower + 1);
  return mixHex(stops[lower], stops[upper], idx - lower);
};

export const AddSubjectModal = ({ title, placeholder, initialName = '', initialDifficulty = 1, onClose, onSubmit }: Props) => {
  const [name, setName] = useState(initialName);
  const [difficulty, setDifficulty] = useState(initialDifficulty); // 1.00 ~ 5.00 연속값

  const stops = useMemo(() => DIFF_LABELS.map(d => getDifficultyColor(d.level)), []);
  const liveColor = useMemo(() => colorAt(difficulty, stops), [difficulty, stops]);
  const percent = ((difficulty - 1) / 4) * 100;
  const nearestLevel = Math.min(5, Math.max(1, Math.round(difficulty)));
  const nearestLabel = DIFF_LABELS.find(d => d.level === nearestLevel)?.label ?? '';

  const trackGradient = `linear-gradient(90deg, ${stops.map((c, i) => `${c} ${(i / (stops.length - 1)) * 100}%`).join(', ')})`;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim()) {
      onSubmit(name.trim(), Math.round(difficulty));
      onClose();
    }
  };

  const isLocked = name.trim().length > 0;

  return (
    <div className="absolute inset-0 z-[300] bg-space-black/70 backdrop-blur-md flex items-center justify-center pointer-events-auto" onMouseDown={onClose}>

      {/* 렌즈 왜곡 배경 (터미널 뷰) */}
      <div className="absolute inset-0 pointer-events-none z-0 bg-[linear-gradient(rgba(0,229,255,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(0,229,255,0.02)_1px,transparent_1px)] bg-[length:40px_4px,40px_100%] opacity-60 mix-blend-screen" />

      <form
        onSubmit={handleSubmit}
        onMouseDown={e => e.stopPropagation()}
        className="relative z-10 w-[560px] bg-space-panel/95 border border-hologram-cyan/30 flex flex-col p-8 [clip-path:polygon(0_0,95%_0,100%_5%,100%_100%,5%_100%,0_95%)] transition-shadow duration-500"
        style={{ boxShadow: `0 0 40px -6px ${liveColor}55, 0 0 0 1px rgba(0,229,255,0.05)` }}
      >

        {/* 장식용 프레임 */}
        <div className="absolute top-0 left-0 w-8 h-8 border-t-2 border-l-2 border-hologram-cyan m-1" />
        <div className="absolute bottom-0 right-0 w-8 h-8 border-b-2 border-r-2 border-hologram-cyan m-1" />

        <button type="button" onClick={onClose} className="absolute top-4 right-4 z-50 w-10 h-10 flex items-center justify-center text-hologram-cyan/50 hover:text-hologram-cyan text-xl transition bg-hologram-cyan/5 border border-hologram-cyan/20 hover:shadow-hologram-glow hover:bg-hologram-cyan/20 cursor-pointer">
          ✕
        </button>

        {/* 헤더: 관제실 텔레메트리 스트립 */}
        <div className="border-b border-hologram-cyan/30 pb-4 mb-8">
          <div className="flex items-center justify-between mb-2">
            <p
              className=" text-[10px] tracking-[0.2em] px-2 py-1 border transition-colors duration-300"
              style={{
                color: isLocked ? '#4ade80' : 'rgba(0,229,255,0.4)',
                borderColor: isLocked ? '#4ade8060' : 'rgba(0,229,255,0.2)',
              }}
            >
              {isLocked ? 'DESIGNATION LOCKED' : 'AWAITING DESIGNATION'}
            </p>
          </div>
          <h2 className="text-2xl font-light text-white tracking-[0.2em]">{title}</h2>
        </div>

        {/* 이름 입력 */}
        <div className="relative mb-5 group">
          <input
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder={placeholder}
            className="w-full bg-hologram-cyan/5 border border-hologram-cyan/20 pl-12 pr-4 py-4 text-lg  text-hologram-cyan outline-none focus:border-hologram-cyan focus:bg-hologram-cyan/10 transition-colors placeholder:text-hologram-cyan/20 [clip-path:polygon(0_0,100%_0,100%_90%,98%_100%,0_100%)]"
            autoFocus
            spellCheck={false}
          />
        </div>

        {/* 난이도: 드래그 슬라이더 + %에 따른 실시간 색상 보간 */}
        <div className="mb-10">
          <div className="flex items-end justify-between mb-3">
            <p className="text-hologram-cyan/60  text-me tracking-widest">DIFFICULTY</p>
            <p
              className=" text-sm tracking-widest transition-colors duration-150"
              style={{ color: liveColor, textShadow: `0 0 12px ${liveColor}80` }}
            >
              LV {nearestLevel} · {nearestLabel} · {Math.round(percent)}%
            </p>
          </div>

          <div className="relative py-3">
            <input
              type="range"
              min={1}
              max={5}
              step={0.01}
              value={difficulty}
              onChange={e => setDifficulty(parseFloat(e.target.value))}
              className="orbit-slider w-full"
              style={{
                ['--track-gradient' as string]: trackGradient,
                ['--thumb-color' as string]: liveColor,
              }}
            />

            {/* 눈금 */}
            <div className="flex justify-between mt-2 px-[2px]">
              {DIFF_LABELS.map(d => {
                const active = d.level === nearestLevel;
                const c = stops[d.level - 1];
                return (
                  <div key={d.level} className="flex flex-col items-center gap-1" style={{ width: '10%' }}>
                    <div
                      className="w-px transition-all duration-150"
                      style={{ height: active ? 8 : 4, backgroundColor: active ? c : `${c}40` }}
                    />
                    <span
                      className=" text-[14px] tracking-tighter transition-colors duration-150"
                      style={{ color: active ? c : `${c}50` }}
                    >
                      {d.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="border-t border-hologram-cyan/20 pt-6 flex justify-end">
          <button
            type="submit"
            className="px-8 py-3 bg-hologram-cyan/10 border  tracking-[0.3em] font-bold transition-all [clip-path:polygon(10%_0,100%_0,100%_100%,0_100%)]"
            style={{ borderColor: liveColor, color: liveColor, boxShadow: `0 0 15px ${liveColor}40` }}
          >
            {initialName ? 'UPDATE ORBIT' : 'INITIALIZE ORBIT'}
          </button>
        </div>
      </form>

      <style>{`
        .orbit-slider {
          -webkit-appearance: none;
          appearance: none;
          height: 6px;
          background: transparent;
          cursor: pointer;
        }
        .orbit-slider::-webkit-slider-runnable-track {
          height: 6px;
          border-radius: 1px;
          background: var(--track-gradient);
        }
        .orbit-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 16px;
          height: 16px;
          margin-top: -5px;
          border-radius: 2px;
          transform: rotate(45deg);
          background: var(--thumb-color);
          border: 2px solid rgba(255,255,255,0.85);
          box-shadow: 0 0 10px var(--thumb-color);
        }
        .orbit-slider::-moz-range-track {
          height: 6px;
          border-radius: 1px;
          background: var(--track-gradient);
        }
        .orbit-slider::-moz-range-progress {
          background: transparent;
        }
        .orbit-slider::-moz-range-thumb {
          width: 16px;
          height: 16px;
          border-radius: 2px;
          transform: rotate(45deg);
          background: var(--thumb-color);
          border: 2px solid rgba(255,255,255,0.85);
          box-shadow: 0 0 10px var(--thumb-color);
        }
      `}</style>
    </div>
  );
};