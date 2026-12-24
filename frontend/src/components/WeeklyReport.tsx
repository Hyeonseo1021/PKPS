import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { buildWeeklyReport } from '../utils/weeklyReport';

const short = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
    <h3 className="mb-3 text-sm font-medium tracking-wide text-hologram-cyan">{title}</h3>
    {children}
  </section>
);

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div>
    <div className="text-2xl text-white">{value}</div>
    <div className="mt-0.5 text-sm text-white/55">{label}</div>
  </div>
);

/** The weekly mission-control report. Opens by itself once a week (see App) or from the HUD. */
export const WeeklyReport = ({ onClose }: { onClose: () => void }) => {
  const planets = useAppStore(s => s.planets);
  const records = useAppStore(s => s.knowledgeRecords);
  const terms = useAppStore(s => s.terms);
  const stats = useAppStore(s => s.studyStats);
  const graph = useAppStore(s => s.conceptGraph);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  const setConstellationOpen = useAppStore(s => s.setConstellationOpen);
  const capsules = useAppStore(s => s.capsules);
  const achievements = useAppStore(s => s.achievements);
  const setCapsuleVaultOpen = useAppStore(s => s.setCapsuleVaultOpen);
  const [now] = useState(() => Date.now());

  useEffect(() => { void fetchStudyStats(); }, [fetchStudyStats]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const report = useMemo(
    () => buildWeeklyReport({ planets, records, terms, days: stats?.days ?? [], graph, now, achievements, capsules }),
    [planets, records, terms, stats, graph, now, achievements, capsules],
  );

  return createPortal(
    <div className="fixed inset-0 z-[900] flex items-center justify-center bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div
        className="max-h-[88vh] w-[min(56rem,92vw)] overflow-y-auto rounded-3xl border border-white/10 bg-[#070b16]/95 p-8 shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm tracking-widest text-hologram-cyan/80">주간 관제 보고서</p>
            <h2 className="mt-1 text-3xl text-white">{short(report.from)} ~ {short(report.to)}</h2>
          </div>
          <button onClick={() => { onClose(); useAppStore.getState().setTimelapseOpen(true); }} className="shrink-0 rounded-xl border border-white/15 px-4 py-2 text-sm text-white/80 hover:bg-white/[0.06] hover:text-white">우주 타임랩스 보기</button>
        </div>
        <p className="mt-2 text-white/60">
          {report.quiet ? '이번 주는 조용했어요. 관제실은 언제든 다시 출발할 준비가 돼 있어요.' : '지난 7일 동안 우주에서 있었던 일이에요.'}
        </p>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <Section title="이번 주 비행">
            <div className="grid grid-cols-3 gap-4">
              <Stat label="공부한 날" value={`${report.studyDays}일`} />
              <Stat label="푼 문제" value={`${report.items}개`} />
              <Stat label="정답률" value={report.accuracy === null ? '-' : `${report.accuracy}%`} />
              <Stat label="공부 시간" value={`${report.minutes}분`} />
              <Stat label="새 기록" value={`${report.newNotes}개`} />
              <Stat label="새 용어" value={`${report.newTerms}개`} />
            </div>
            {report.bestStreakDay && <p className="mt-4 text-sm text-white/60">가장 많이 푼 날: {short(report.bestStreakDay)}</p>}
          </Section>

          <Section title="행성별">
            {report.planets.length === 0
              ? <p className="text-white/55">이번 주에 새로 쌓인 기록이나 용어가 없어요.</p>
              : (
                <ul className="space-y-2">
                  {report.planets.map(p => (
                    <li key={p.id} className="flex items-baseline justify-between gap-3 text-white/85">
                      <span className="truncate">{p.name}</span>
                      <span className="shrink-0 text-sm text-white/55">기록 {p.newNotes} · 용어 {p.newTerms} · 평균 이해도 {p.average}%</span>
                    </li>
                  ))}
                </ul>
              )}
          </Section>

          <Section title="위성">
            <p className="text-white/85">위성 {report.moons}개 중 {report.settled}개에 착륙했고, 그중 도시가 {report.cities}개예요.</p>
            {report.fresh.length > 0 && (
              <p className="mt-3 text-sm text-emerald-300/90">한 단계 자란 위성: {report.fresh.map(m => `${m.name}(${m.stage})`).join(', ')}</p>
            )}
            {report.cooling.length > 0 && (
              <p className="mt-2 text-sm text-sky-200/90">식어 가는 위성: {report.cooling.map(m => `${m.planet} · ${m.name}`).join(', ')}</p>
            )}
          </Section>

          <Section title="약점과 개념">
            {report.weak.length === 0
              ? <p className="text-white/55">눈에 띄는 약점이 없어요.</p>
              : (
                <ul className="space-y-1.5">
                  {report.weak.map(w => (
                    <li key={`${w.kind}-${w.id}`} className="text-white/85">
                      {w.title} <span className="text-sm text-white/50">{w.reasons.join(', ')}</span>
                    </li>
                  ))}
                </ul>
              )}
            <p className="mt-3 text-sm text-white/60">
              개념 {report.concepts}개
              {report.unmapped > 0 && <> · 개념이 없는 기록 {report.unmapped}개 <button onClick={() => { onClose(); setConstellationOpen(true); }} className="ml-1 text-hologram-cyan hover:underline">별 찾기</button></>}
            </p>
          </Section>

          <Section title="다음 7일">
            <p className="text-white/85">복습 예정 {report.reviewsAhead}개{report.busiest ? `, ${report.busiest.weekday}요일이 가장 많아요(${report.busiest.count}개).` : '.'}</p>
            {(() => {
              const week = now + 7 * 24 * 60 * 60 * 1000;
              const arriving = capsules.filter(c => !c.openedAt && Date.parse(c.opensAt) <= week).length;
              return arriving > 0 ? (
                <p className="mt-2 text-sm text-hologram-cyan/90">
                  시간 캡슐 {arriving}개가 도착해요 <button onClick={() => { onClose(); setCapsuleVaultOpen(true); }} className="ml-1 underline-offset-2 hover:underline">보관함</button>
                </p>
              ) : null;
            })()}
            {report.exams.map(e => (
              <p key={e.planet + e.name} className="mt-2 text-sm text-amber-200/90">{e.planet} {e.name}: {e.daysLeft === 0 ? '오늘' : `${e.daysLeft}일 남음`}</p>
            ))}
          </Section>

          {report.training && (
            <Section title="훈련 기록">
              {report.training.medals.length > 0
                ? <p className="text-white/85">이번 주 받은 훈장: <span className="text-amber-200">{report.training.medals.join(', ')}</span></p>
                : <p className="text-white/55">이번 주에 새로 받은 훈장은 없어요.</p>}
              {report.training.capsulesOpened > 0 && (
                <p className="mt-2 text-sm text-white/70">시간 캡슐 {report.training.capsulesOpened}개를 열었어요{report.training.capsulesGrown > 0 ? ` · 그중 ${report.training.capsulesGrown}개는 그때보다 잘 알았어요` : ''}.</p>
              )}
              {report.training.calibration
                ? <p className="mt-2 text-sm text-white/70">확신도 감(지금까지 {report.training.calibration.rated}개): {report.training.calibration.verdict.split('.')[0]}.</p>
                : <p className="mt-2 text-sm text-white/50">연습할 때 확신도를 고르면 내 감이 얼마나 맞는지 알려 줘요.</p>}
              <p className="mt-2 text-sm text-white/55">
                훈련 로봇 {report.training.robot} · 집중 항해 {report.training.voyages}번 · 실전 문제 {report.training.repairs}번 · 행성 직렬 {report.training.alignments}번 (지금까지)
              </p>
            </Section>
          )}

          <Section title="추천 항로">
            <ol className="list-decimal space-y-2 pl-5 text-white/85">
              {report.advice.map(a => <li key={a}>{a}</li>)}
            </ol>
          </Section>
        </div>

        <div className="mt-6 flex justify-end">
          <button onClick={onClose} className="rounded-xl bg-hologram-cyan/15 px-6 py-2.5 text-white hover:bg-hologram-cyan/25">확인</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
