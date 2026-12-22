import { useEffect } from 'react';
import { toward } from '../utils/focusVoyage';
import { calibrate, LEVELS, needleAngle, type Confidence, type Totals } from '../utils/confidence';

/** "How sure are you?" above a practice card: three chips, also keys 1/2/3 when not typing. */
export function ConfidenceBar({ value, onChange }: { value: Confidence | null; onChange: (c: Confidence) => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = Boolean(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable));
      // While typing an answer the digits belong to the answer: Alt + 1/2/3 still works there.
      if (e.ctrlKey || e.metaKey || (typing && !e.altKey)) return;
      const hit = LEVELS.find(l => l.key === e.key || e.code === `Digit${l.key}`);
      if (hit) { e.preventDefault(); onChange(hit.level); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onChange]);
  return (
    <div className="mb-8 flex flex-wrap items-center gap-3">
      <span className="text-sm text-white/60">답하기 전에, 얼마나 자신 있어요? <span className="text-white/40">(키 1·2·3, 입력 칸에서는 Alt+숫자)</span></span>
      {LEVELS.map(l => (
        <button
          key={l.level}
          onClick={() => onChange(l.level)}
          aria-pressed={value === l.level}
          className={`rounded-full border px-4 py-1.5 text-sm transition-colors ${value === l.level
            ? 'border-hologram-cyan/80 bg-hologram-cyan/20 text-white'
            : 'border-white/15 text-white/70 hover:border-white/35 hover:text-white'}`}
        >
          {l.label} <span className="ml-1 text-xs text-white/40">{l.key}</span>
        </button>
      ))}
    </div>
  );
}

/** The half-circle dial: left = overconfident, middle = well calibrated, right = underconfident. */
function Dial({ bias }: { bias: number }) {
  const angle = needleAngle(bias);
  return (
    <svg viewBox="-24 0 268 132" className="h-32 w-64" role="img" aria-label="확신도 계기판">
      <defs>
        <linearGradient id="dial" x1="0" x2="1">
          <stop offset="0" stopColor="#fb7185" /><stop offset="0.5" stopColor="#5eead4" /><stop offset="1" stopColor="#93c5fd" />
        </linearGradient>
      </defs>
      <path d="M20 110 A90 90 0 0 1 200 110" fill="none" stroke="url(#dial)" strokeWidth="10" strokeLinecap="round" opacity="0.85" />
      {[-90, -45, 0, 45, 90].map(a => (
        <line key={a} x1="110" y1="30" x2="110" y2="38" stroke="white" strokeOpacity="0.5" strokeWidth="2" transform={`rotate(${a} 110 110)`} />
      ))}
      <g style={{ transition: 'transform 900ms cubic-bezier(.2,1.4,.4,1)', transform: `rotate(${angle}deg)`, transformOrigin: '110px 110px' }}>
        <line x1="110" y1="110" x2="110" y2="34" stroke="white" strokeWidth="3" strokeLinecap="round" />
      </g>
      <circle cx="110" cy="110" r="6" fill="white" />
      <text x="20" y="128" fill="white" fillOpacity="0.6" fontSize="11" textAnchor="middle">과신</text>
      <text x="110" y="128" fill="white" fillOpacity="0.6" fontSize="11" textAnchor="middle">정확</text>
      <text x="200" y="128" fill="white" fillOpacity="0.6" fontSize="11" textAnchor="middle">자신감 부족</text>
    </svg>
  );
}

/** After a session: this round's dial, the confident mistakes and lucky guesses, and the running record. */
export function ConfidenceReport({ session, overall, risky, lucky }: {
  session: Totals; overall: Totals; risky: string[]; lucky: string[];
}) {
  const now = calibrate(session);
  const all = calibrate(overall);
  const shown = now ?? all;
  if (!shown && risky.length === 0 && lucky.length === 0) {
    return <p className="mt-8 text-sm text-white/55">확신도를 3개 이상 고르면 계기판이 움직여요.</p>;
  }
  return (
    <section className="mx-auto mt-10 max-w-[40rem] rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-left">
      <h2 className="text-sm tracking-widest text-hologram-cyan/80">확신도 계기판</h2>
      {shown && (
        <div className="mt-3 flex flex-wrap items-center gap-6">
          <Dial bias={shown.bias} />
          <div className="min-w-[14rem] flex-1">
            <p className="leading-7 text-white/90">{shown.verdict}</p>
            <ul className="mt-3 space-y-1 text-sm text-white/65">
              {shown.levels.filter(l => l.n > 0).map(l => (
                <li key={l.level}>'{toward(l.label).slice(0, l.label.length)}'{toward(l.label).slice(l.label.length)} 고른 {l.n}개 중 {Math.round((l.rate ?? 0) * 100)}% 정답</li>
              ))}
            </ul>
            {!now && all && <p className="mt-2 text-xs text-white/45">이번엔 고른 게 적어서 지금까지 전체({all.rated}개)로 보여 줘요.</p>}
            {now && all && all.rated > now.rated && <p className="mt-2 text-xs text-white/45">지금까지 전체 {all.rated}개: {all.verdict.split('.')[0]}.</p>}
          </div>
        </div>
      )}
      {risky.length > 0 && (
        <div className="mt-5">
          <p className="text-rose-200">자신 있게 틀린 것 {risky.length}개 — 가장 위험한 약점이라 두 번 틀린 것으로 쳐서 약점 목록 앞쪽에 올렸어요.</p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-white/75">{risky.slice(0, 6).map((t, i) => <li key={i}>{t}</li>)}</ul>
        </div>
      )}
      {lucky.length > 0 && (
        <div className="mt-4">
          <p className="text-amber-100">모르는데 맞힌 것 {lucky.length}개 — 운이 좋았던 거라 아직 익힌 걸로 치지 않았어요.</p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-white/75">{lucky.slice(0, 6).map((t, i) => <li key={i}>{t}</li>)}</ul>
        </div>
      )}
    </section>
  );
}
