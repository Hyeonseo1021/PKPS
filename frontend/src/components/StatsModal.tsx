import { useEffect, useState } from 'react';
import { getDifficultyColor, useAppStore } from '../store/appStore';
import { API_BASE } from '../utils/api';
import { readApiResponse } from '../utils/apiError';
import { compare, dailySeries, datePosition, understandingChange, type ProgressPoint } from '../utils/stats';

const SPAN = 30;
const PROGRESS_SPAN = 90;
const W = 640;
const H = 140;
const PAD = 24;

const shortDate = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** Study statistics: the last 30 days against the 30 before, and understanding per subject over time. */
export const StatsModal = ({ onClose }: { onClose: () => void }) => {
  const stats = useAppStore(s => s.studyStats);
  const planets = useAppStore(s => s.planets);
  const profileId = useAppStore(s => s.profileId);
  const [progress, setProgress] = useState<Record<string, ProgressPoint[]> | null>(null);

  useEffect(() => {
    if (!profileId) return;
    const controller = new AbortController();
    fetch(`${API_BASE}/practice/progress?days=${PROGRESS_SPAN}`, { headers: { 'X-Profile-Id': profileId }, signal: controller.signal })
      .then(res => readApiResponse<{ planets: Record<string, ProgressPoint[]> }>(res, ''))
      .then(data => setProgress(data.planets))
      .catch(() => { if (!controller.signal.aborted) setProgress({}); });
    return () => controller.abort();
  }, [profileId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const today = stats?.today;
  const series = stats && today ? dailySeries(stats.days, today, SPAN) : [];
  const period = stats && today ? compare(stats.days, today, SPAN) : null;
  const maxItems = Math.max(1, ...series.map(p => p.items));
  const barWidth = (W - PAD * 2) / SPAN;
  const accuracyPath = series
    .map((p, i) => (p.accuracy === null ? null : `${PAD + barWidth * (i + 0.5)},${H - PAD - ((H - PAD * 2) * p.accuracy) / 100}`))
    .filter(Boolean)
    .join(' ');

  const subjects = planets.map(planet => ({ planet, points: progress?.[planet.id] ?? [] })).filter(s => s.points.length > 0);
  const x = (date: string) => PAD + (W - PAD * 2) * datePosition(date, today ?? date, PROGRESS_SPAN);
  const y = (value: number) => H - PAD - ((H - PAD * 2) * value) / 100;

  return (
    <div className="fixed inset-0 z-[600] flex items-center justify-center bg-base/80 backdrop-blur-md pointer-events-auto" onMouseDown={onClose}>
      <div role="dialog" aria-labelledby="stats-title" onMouseDown={event => event.stopPropagation()}
        className="custom-scrollbar max-h-[90vh] w-[760px] max-w-[94vw] overflow-y-auto rounded-3xl border border-white/10 bg-[#070b16]/95 p-8 text-white shadow-2xl">
        <div className="flex items-start justify-between">
          <h2 id="stats-title" className="text-xl">학습 통계</h2>
          <button onClick={onClose} aria-label="닫기" className="h-8 w-8 rounded-full text-white/60 hover:bg-white/10 hover:text-white">✕</button>
        </div>

        {!period ? (
          <p className="mt-6 text-white/70">학습 기록을 불러오는 중…</p>
        ) : (
          <>
            <h3 className="mt-6 text-sm text-white/70">최근 {SPAN}일 <span className="text-white/55">(그 전 {SPAN}일과 비교)</span></h3>
            <div className="mt-3 grid grid-cols-4 gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.08]">
              {[
                ['공부한 날', `${period.now.activeDays}일`, period.now.activeDays - period.before.activeDays],
                ['푼 문제', `${period.now.items}`, period.itemsChange],
                ['정답률', period.now.accuracy === null ? '—' : `${period.now.accuracy}%`, period.accuracyChange],
                ['공부 시간', `${period.now.minutes}분`, period.now.minutes - period.before.minutes],
              ].map(([label, value, change]) => (
                <div key={label as string} className="bg-panel p-4">
                  <p className="text-sm text-white/65">{label}</p>
                  <p className="mt-1 text-2xl">{value}</p>
                  {typeof change === 'number' && change !== 0 && (
                    <p className={`mt-0.5 text-xs ${change > 0 ? 'text-success' : 'text-white/65'}`}>{signed(change)}{label === '정답률' ? '%p' : ''}</p>
                  )}
                </div>
              ))}
            </div>

            <h3 className="mt-8 text-sm text-white/70">날마다 푼 문제와 정답률</h3>
            <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label={`최근 ${SPAN}일 푼 문제와 정답률`}>
              {[0, 50, 100].map(v => (
                <g key={v}>
                  <line x1={PAD} x2={W - PAD} y1={y(v)} y2={y(v)} stroke="currentColor" className="text-white/[0.07]" />
                  <text x={W - PAD + 4} y={y(v) + 4} fontSize="10" fill="currentColor" className="text-white/55">{v}%</text>
                </g>
              ))}
              {series.map((p, i) => (
                <rect key={p.date} x={PAD + barWidth * i + 1} width={Math.max(1, barWidth - 2)}
                  y={H - PAD - ((H - PAD * 2) * p.items) / maxItems} height={((H - PAD * 2) * p.items) / maxItems}
                  rx="2" fill="currentColor" className="text-hologram-blue/40">
                  <title>{`${p.date} · ${p.items}문제${p.accuracy === null ? '' : ` · 정답률 ${p.accuracy}%`}`}</title>
                </rect>
              ))}
              {accuracyPath && <polyline points={accuracyPath} fill="none" stroke="currentColor" strokeWidth="2" className="text-hologram-cyan" />}
              <text x={PAD} y={H - 6} fontSize="10" fill="currentColor" className="text-white/55">{shortDate(series[0].date)}</text>
              <text x={W - PAD} y={H - 6} fontSize="10" fill="currentColor" textAnchor="end" className="text-white/55">오늘</text>
            </svg>
            <p className="flex gap-4 text-xs text-white/65">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-hologram-blue/40" />푼 문제(막대)</span>
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-hologram-cyan" />정답률(선)</span>
            </p>
          </>
        )}

        <h3 className="mt-8 text-sm text-white/70">과목별 이해도 변화 <span className="text-white/55">(최근 {PROGRESS_SPAN}일)</span></h3>
        {progress === null ? (
          <p className="mt-3 text-sm text-white/65">불러오는 중…</p>
        ) : subjects.length === 0 || !today ? (
          <p className="mt-3 text-sm text-white/65">오늘부터 하루 한 번 과목별 이해도를 기록해요. 며칠 지나면 여기에 변화가 그려져요.</p>
        ) : (
          <>
            <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label="과목별 평균 이해도 변화">
              {[0, 50, 100].map(v => (
                <g key={v}>
                  <line x1={PAD} x2={W - PAD} y1={y(v)} y2={y(v)} stroke="currentColor" className="text-white/[0.07]" />
                  <text x={W - PAD + 4} y={y(v) + 4} fontSize="10" fill="currentColor" className="text-white/55">{v}%</text>
                </g>
              ))}
              {subjects.map(({ planet, points }) => (
                <g key={planet.id}>
                  {points.length > 1 && (
                    <polyline points={points.map(p => `${x(p.date)},${y(p.understanding)}`).join(' ')} fill="none" stroke={getDifficultyColor(planet.difficulty)} strokeWidth="2" />
                  )}
                  {points.map(p => (
                    <circle key={p.date} cx={x(p.date)} cy={y(p.understanding)} r="3" fill={getDifficultyColor(planet.difficulty)}>
                      <title>{`${planet.name} · ${p.date} · 이해도 ${p.understanding}%`}</title>
                    </circle>
                  ))}
                </g>
              ))}
              <text x={W - PAD} y={H - 6} fontSize="10" fill="currentColor" textAnchor="end" className="text-white/55">오늘</text>
            </svg>
            <ul className="mt-2 grid grid-cols-2 gap-2">
              {subjects.map(({ planet, points }) => {
                const last = points[points.length - 1];
                const change = understandingChange(points);
                return (
                  <li key={planet.id} className="flex items-center gap-3 rounded-xl border border-white/[0.06] px-4 py-3">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: getDifficultyColor(planet.difficulty) }} />
                    <span className="min-w-0 flex-1 truncate">{planet.name}</span>
                    <span className="text-sm text-white/85">{last.understanding}%</span>
                    {change !== null && change !== 0 && (
                      <span className={`text-xs ${change > 0 ? 'text-success' : 'text-white/65'}`}>{signed(change)}</span>
                    )}
                    <span className="text-xs text-white/60">익힘 {last.mastered}/{last.notes}</span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
};
