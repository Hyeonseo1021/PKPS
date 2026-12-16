import type { SpeakingFeedback } from '../utils/speakingFeedback';

const PACE_LABEL = { slow: '조금 느림', good: '적당함', fast: '조금 빠름' } as const;

/** Pace, fillers and long silences from voice answers. */
export const SpeakingFeedbackPanel = ({ feedback }: { feedback: SpeakingFeedback }) => {
  const fillerText = feedback.fillers.slice(0, 4).map(f => `${f.word} ${f.count}`).join(', ');
  const items = [
    { label: '말하기 속도', value: `${feedback.rate} ${feedback.rateUnit}`, note: PACE_LABEL[feedback.pace], warn: feedback.pace !== 'good' },
    { label: '군말', value: `${feedback.fillerCount}회`, note: fillerText || '거의 없음', warn: feedback.fillerCount >= 4 },
    { label: '긴 침묵', value: `${feedback.pauses}회`, note: `녹음 중 ${Math.round(feedback.silenceRatio * 100)}%가 침묵`, warn: feedback.pauses >= 3 || feedback.silenceRatio > 0.4 },
  ];
  return (
    <section aria-label="말하기 피드백" className="mt-6 rounded-3xl border border-white/10 bg-black/30 p-6">
      <p className="mb-4 text-sm font-medium text-white/70">말하기 피드백 · 실제로 말한 시간 {feedback.speakingSeconds}초</p>
      <div className="grid grid-cols-3 gap-4">
        {items.map(item => (
          <div key={item.label} className="flex flex-col gap-1">
            <span className="text-xs text-white/60">{item.label}</span>
            <span className="text-xl text-white">{item.value}</span>
            <span className={`text-sm ${item.warn ? 'text-warning' : 'text-success'}`}>{item.note}</span>
          </div>
        ))}
      </div>
    </section>
  );
};
