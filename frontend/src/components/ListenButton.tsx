import { useAlienVoice } from '../utils/voice';

/** "▶ 듣기 / 느리게" for a word or sentence in a study language (pronunciation practice). */
export const ListenButton = ({ text, speechTag, className = '' }: { text: string; speechTag: string; className?: string }) => {
  const { speak, stop, speaking } = useAlienVoice(speechTag, { pitch: 1, rate: 0.95 });
  if (!text.trim()) return null;
  const chip = 'rounded-full border border-white/15 px-3.5 py-1.5 text-sm text-white/78 transition-colors hover:border-hologram-cyan/50 hover:text-hologram-cyan';
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <button type="button" onClick={() => (speaking ? stop() : speak(text))} className={chip}>{speaking ? '■ 멈추기' : '▶ 듣기'}</button>
      {!speaking && <button type="button" onClick={() => speak(text, true)} className={chip}>느리게</button>}
    </span>
  );
};
