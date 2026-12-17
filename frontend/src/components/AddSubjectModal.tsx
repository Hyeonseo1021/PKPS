import { useMemo, useRef, useState } from 'react';
import { difficultyLabel, getDifficultyColor } from '../store/appStore';
import { requestErrorMessage } from '../utils/apiError';
import { DEFAULT_LANGUAGE, STUDY_LANGUAGES } from '../utils/languages';
import { PLANET_KINDS, type PlanetKind } from '../utils/planetSurface';

interface Props {
  title: string;
  placeholder: string;
  initialName?: string;
  initialDifficulty?: number;
  /** Shows the study-language picker (planets only). */
  showLanguage?: boolean;
  initialLanguage?: string;
  /** Shows the planet-look picker (planets only). null: chosen by the planet's id. */
  showSurface?: boolean;
  initialSurface?: PlanetKind | null;
  onClose: () => void;
  onSubmit: (name: string, difficulty: number, language: string, surface: PlanetKind | 'auto') => Promise<void>;
}

const DIFF_LABELS = [1, 2, 3, 4, 5].map(level => ({ level, label: difficultyLabel(level) }));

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

export const AddSubjectModal = ({ title, placeholder, initialName = '', initialDifficulty = 1, showLanguage = false, initialLanguage = DEFAULT_LANGUAGE, showSurface = false, initialSurface = null, onClose, onSubmit }: Props) => {
  const [name, setName] = useState(initialName);
  const [language, setLanguage] = useState(initialLanguage);
  const [surface, setSurface] = useState<PlanetKind | 'auto'>(initialSurface ?? 'auto');
  const [difficulty, setDifficulty] = useState(initialDifficulty); // 1.00 ~ 5.00 연속값
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const submitInFlight = useRef(false);

  const stops = useMemo(() => DIFF_LABELS.map(d => getDifficultyColor(d.level)), []);
  const liveColor = useMemo(() => colorAt(difficulty, stops), [difficulty, stops]);
  const percent = ((difficulty - 1) / 4) * 100;
  const nearestLevel = Math.min(5, Math.max(1, Math.round(difficulty)));
  const nearestLabel = DIFF_LABELS.find(d => d.level === nearestLevel)?.label ?? '';

  const trackGradient = `linear-gradient(90deg, ${stops.map((c, i) => `${c}${(i / (stops.length - 1)) * 100}%`).join(', ')})`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitInFlight.current) return;
    submitInFlight.current = true;
    setIsSaving(true);
    setError('');
    try {
      await onSubmit(name.trim(), Math.round(difficulty), language, surface);
      onClose();
    } catch (cause) {
      setError(requestErrorMessage(cause, '저장하지 못했습니다. 백엔드 연결을 확인하고 다시 시도해 주세요.'));
    } finally {
      submitInFlight.current = false;
      setIsSaving(false);
    }
  };


  return (
    <div className="absolute inset-0 z-[300] bg-base/60 backdrop-blur-md flex items-center justify-center pointer-events-auto transition-all" onMouseDown={() => { if (!submitInFlight.current) onClose(); }}>
      <form
        onSubmit={handleSubmit}
        onMouseDown={e => e.stopPropagation()}
        className="relative z-10 w-[500px] bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl flex flex-col p-8 transition-shadow duration-500 font-sans"
        style={{ boxShadow: `0 20px 50px -10px ${liveColor}30, inset 0 0 0 1px rgba(255,255,255,0.05)` }}
      >
        {/* 닫기 버튼 */}
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); if (!submitInFlight.current) onClose(); }}
          disabled={isSaving}
          className="absolute top-6 right-6 z-50 w-8 h-8 flex items-center justify-center rounded-full text-white/60 hover:text-white hover:bg-white/10 transition-all cursor-pointer pointer-events-auto"
        >
          ✕
        </button>

        {/* 헤더 */}
        <div className="border-b border-white/10 pb-5 mb-8">
          <h2 className="text-2xl font-normal text-white/95 tracking-[0.15em]">{title}</h2>
        </div>

        {/* 이름 입력 */}
        <div className="relative mb-8">
          <input
            value={name}
            onChange={e => setName(e.target.value)}
            disabled={isSaving}
            placeholder={placeholder}
            className="w-full bg-black/20 border border-white/10 rounded-xl px-5 py-4 text-lg text-white outline-none focus:border-hologram-cyan/50 focus:bg-white/5 transition-all placeholder:text-white/35 shadow-inner"
            autoFocus
            spellCheck={false}
          />
        </div>

        {/* 학습 언어: 외계인이 이 언어로 묻고 듣고 말한다 */}
        {showLanguage && (
          <div className="mb-8">
            <p className="mb-3 px-1 text-white/60 text-xs tracking-[0.2em] font-medium">언어</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="학습 언어">
              {STUDY_LANGUAGES.map(lang => {
                const active = lang.code === language;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={isSaving}
                    onClick={() => setLanguage(lang.code)}
                    className="rounded-full border px-4 py-1.5 text-xs transition-all"
                    style={active
                      ? { color: liveColor, borderColor: `${liveColor}80`, backgroundColor: `${liveColor}15` }
                      : { color: 'rgba(255,255,255,0.5)', borderColor: 'rgba(255,255,255,0.1)' }}
                  >
                    {lang.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 행성 모습: 자동(행성마다 정해짐) 또는 7가지 중 하나 */}
        {showSurface && (
          <div className="mb-8">
            <p className="mb-3 px-1 text-white/60 text-xs tracking-[0.2em] font-medium">행성 모습</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="행성 모습">
              {[{ kind: 'auto' as const, label: '자동', swatch: null as string | null }, ...PLANET_KINDS].map(option => {
                const active = option.kind === surface;
                return (
                  <button
                    key={option.kind}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={isSaving}
                    onClick={() => setSurface(option.kind)}
                    className="flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs transition-all"
                    style={active
                      ? { color: liveColor, borderColor: `${liveColor}80`, backgroundColor: `${liveColor}15` }
                      : { color: 'rgba(255,255,255,0.6)', borderColor: 'rgba(255,255,255,0.1)' }}
                  >
                    {option.swatch && <span className="h-2.5 w-2.5 rounded-full" style={{ background: option.swatch }} />}
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 난이도 슬라이더 */}
        <div className="mb-10">
          <div className="flex items-end justify-between mb-4 px-1">
            <p className="text-white/60 text-xs tracking-[0.2em] font-medium">난이도</p>
            <p
              className="text-xs tracking-[0.2em] font-medium transition-colors duration-150"
              style={{ color: liveColor, textShadow: `0 0 15px ${liveColor}80` }}
            >
              난이도 {nearestLevel} <span className="mx-1 text-white/35">|</span> {nearestLabel} <span className="mx-1 text-white/35">|</span> {Math.round(percent)}%
            </p>
          </div>

          <div className="relative py-2">
            <input
              type="range"
              min={1}
              max={5}
              step={0.01}
              value={difficulty}
              onChange={e => setDifficulty(parseFloat(e.target.value))}
              disabled={isSaving}
              className="orbit-slider w-full"
              style={{
                ['--track-gradient' as string]: trackGradient,
                ['--thumb-color' as string]: liveColor,
              }}
            />

            {/* 눈금 */}
            <div className="flex justify-between mt-3 px-1">
              {DIFF_LABELS.map(d => {
                const active = d.level === nearestLevel;
                const c = stops[d.level - 1];
                return (
                  <div key={d.level} className="flex flex-col items-center gap-1.5" style={{ width: '10%' }}>
                    <div
                      className="w-px transition-all duration-300 rounded-full"
                      style={{ height: active ? 6 : 3, backgroundColor: active ? c : 'rgba(255,255,255,0.2)' }}
                    />
                    <span
                      className="whitespace-nowrap text-xs font-medium transition-colors duration-300"
                      style={{ color: active ? c : 'rgba(255,255,255,0.3)' }}
                    >
                      {d.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 하단 버튼 */}
        {error && <p role="alert" className="mb-4 text-sm text-danger">{error}</p>}
        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={isSaving || !name.trim()}
            className="w-full sm:w-auto px-8 py-3.5 rounded-xl text-sm tracking-[0.2em] font-bold transition-all hover:brightness-125 relative z-50 pointer-events-auto disabled:cursor-wait disabled:opacity-50"
            style={{
              backgroundColor: `${liveColor}15`,
              color: liveColor,
              border: `1px solid ${liveColor}40`,
              boxShadow: `0 0 20px ${liveColor}10`
            }}
          >
            {isSaving ? '저장 중...' : initialName ? '업데이트' : '생성'}
          </button>
        </div>
      </form>

      <style>{`
        .orbit-slider {
          -webkit-appearance: none;
          appearance: none;
          height: 4px;
          background: transparent;
          cursor: pointer;
        }
        .orbit-slider::-webkit-slider-runnable-track {
          height: 4px;
          border-radius: 2px;
          background: var(--track-gradient);
        }
        .orbit-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 18px;
          height: 18px;
          margin-top: -7px;
          border-radius: 50%;
          background: var(--thumb-color);
          border: 2px solid rgba(255, 255, 255, 0.9);
          box-shadow: 0 0 12px var(--thumb-color);
          transition: transform 0.1s;
        }
        .orbit-slider::-webkit-slider-thumb:hover {
          transform: scale(1.15);
        }
        .orbit-slider::-moz-range-track {
          height: 4px;
          border-radius: 2px;
          background: var(--track-gradient);
        }
        .orbit-slider::-moz-range-progress {
          background: transparent;
        }
        .orbit-slider::-moz-range-thumb {
          width: 18px;
          height: 18px;
          border-radius: 50%;
          background: var(--thumb-color);
          border: 2px solid rgba(255, 255, 255, 0.9);
          box-shadow: 0 0 12px var(--thumb-color);
          transition: transform 0.1s;
        }
        .orbit-slider::-moz-range-thumb:hover {
          transform: scale(1.15);
        }
      `}</style>
    </div>
  );
};
