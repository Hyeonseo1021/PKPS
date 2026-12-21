import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../../store/appStore';
import { getReviewDueType } from '../../utils/reviewSchedule';
import { isTermDue } from '../../utils/practice';
import { isMemo } from '../../utils/records';
import { buildHeatmap } from '../../utils/studyHeatmap';
import { buildForecast } from '../../utils/reviewForecast';
import { missesFromItems } from '../../utils/spaceEvents';
import { findWeakSpots } from '../../utils/weakSpots';
import { weakRootsOf } from '../../utils/concepts';
import { dDay, nextExam } from '../../utils/exam';
import { StatsModal } from '../StatsModal';

const HEAT = ['bg-white/[0.05]', 'bg-hologram-cyan/25', 'bg-hologram-cyan/45', 'bg-hologram-cyan/70', 'bg-hologram-cyan'];

/** Sidebar: today's review at a glance. Practising itself happens in the practice screen. */
export const DailyTaskPanel = () => {
  const knowledgeRecords = useAppStore(s => s.knowledgeRecords);
  const terms = useAppStore(s => s.terms);
  const planets = useAppStore(s => s.planets);
  const openPractice = useAppStore(s => s.openPractice);
  const isSidebarOpen = useAppStore(s => s.isSidebarOpen);
  const dataLoadError = useAppStore(s => s.planetsLoadError || s.recordsLoadError);
  const studyStats = useAppStore(s => s.studyStats);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  const [now, setNow] = useState(Date.now);
  const [showStats, setShowStats] = useState(false);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (isSidebarOpen) void fetchStudyStats();
  }, [isSidebarOpen, fetchStudyStats]);

  const heatmap = studyStats ? buildHeatmap(studyStats.days, studyStats.today, 20) : [];

  const notes = knowledgeRecords.filter(record => !isMemo(record));
  const dueRecords = notes.filter(record => getReviewDueType(record, now) !== null)
    .sort((a, b) => a.understandingLevel - b.understandingLevel);
  const dueTerms = terms.filter(term => isTermDue(term, now)).length;
  const average = notes.length > 0 ? Math.round(notes.reduce((sum, r) => sum + r.understandingLevel, 0) / notes.length) : 0;
  const mastered = notes.filter(r => (r.reviewStage || 0) >= 4).length;
  const planetName = (moonId: string) => planets.find(p => p.moons.some(m => m.id === moonId))?.name ?? '';
  const nothingDue = dueRecords.length === 0 && dueTerms === 0;
  const forecast = buildForecast(knowledgeRecords, terms, now);
  const forecastMax = Math.max(1, ...forecast.map(day => day.records + day.terms));
  const conceptGraph = useAppStore(s => s.conceptGraph);
  const weakSpots = findWeakSpots(knowledgeRecords, terms, missesFromItems(knowledgeRecords, terms), now);
  const exam = nextExam(planets, now);
  const practiseWeak = () => openPractice({
    kind: 'weak',
    recordIds: weakSpots.filter(s => s.kind === 'record').map(s => s.id),
    termIds: weakSpots.filter(s => s.kind === 'term').map(s => s.id),
  });

  return (
    <div
      className={`absolute left-0 top-10 bottom-10 z-40 flex w-[500px] flex-col border-r border-white/[0.08] bg-panel/95 backdrop-blur-3xl pointer-events-auto transition-transform duration-500 ease-out ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}
    >
      <div className="custom-scrollbar flex flex-1 flex-col gap-8 overflow-y-auto p-8 pt-20">
        <section>
          <h1 className="text-2xl text-white">오늘의 복습</h1>
          {exam && (
            <button
              onClick={() => openPractice({ kind: 'planet', planetId: exam.planet.id })}
              className="mt-3 flex w-full items-baseline justify-between rounded-xl border border-warning/30 bg-warning/[0.06] px-4 py-2.5 text-left text-sm transition-colors hover:bg-warning/10"
            >
              <span className="text-white/90">{exam.planet.name} {exam.planet.examName || '시험'}</span>
              <span className="text-warning">{dDay(exam.daysLeft)}</span>
            </button>
          )}
          {dataLoadError ? (
            <p className="mt-4 rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">복습 목록을 불러오지 못했습니다.</p>
          ) : (
            <>
              <p className="mt-2 text-white/78">
                {nothingDue ? '오늘 복습할 것이 없어요.' : `기록 ${dueRecords.length}개, 용어 카드 ${dueTerms}장이 기다리고 있어요.`}
              </p>
              <button
                onClick={() => openPractice({ kind: 'today' })}
                className="mt-5 w-full rounded-xl bg-hologram-cyan py-3.5 text-sm font-medium text-black transition-colors hover:bg-white"
              >
                {nothingDue ? '연습 화면 열기' : '복습 시작하기'}
              </button>
            </>
          )}
        </section>

        <section>
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm text-white/70">학습 기록</h2>
            {studyStats && (
              <p className="text-sm text-white/78">
                {studyStats.streak > 0 ? `${studyStats.streak}일 연속` : '오늘 시작해 보세요'} · 오늘 {studyStats.todayItems}문제
                <button onClick={() => setShowStats(true)} className="ml-3 text-white/65 underline-offset-2 hover:text-white hover:underline">통계</button>
              </p>
            )}
          </div>
          {studyStats ? (
            <div className="mt-3 flex gap-[3px]" role="img" aria-label={`최근 20주 학습 기록, ${studyStats.streak}일 연속`}>
              {heatmap.map(week => (
                <div key={week[0].date} className="flex flex-col gap-[3px]">
                  {week.map(cell => (
                    <span
                      key={cell.date}
                      title={`${cell.date} · ${cell.items}문제`}
                      className={`h-[15px] w-[15px] rounded-[3px] ${cell.future ? 'opacity-0' : HEAT[cell.level]}`}
                    />
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-sm text-white/60">학습 기록을 불러오는 중…</p>
          )}
        </section>

        {!dataLoadError && (
          <section>
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm text-white/70">앞으로 7일</h2>
              <p className="flex items-center gap-3 text-xs text-white/65">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-hologram-cyan" />기록</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-hologram-blue/60" />용어 카드</span>
              </p>
            </div>
            <div className="mt-3 grid grid-cols-7 gap-2" role="img" aria-label={`앞으로 7일 복습량: ${forecast.map(day => `${day.weekday} ${day.records + day.terms}개`).join(', ')}`}>
              {forecast.map(day => {
                const total = day.records + day.terms;
                return (
                  <div key={day.date} className="flex flex-col items-center gap-1.5" title={`${day.date} · 기록 ${day.records}개, 용어 ${day.terms}장`}>
                    <span className="text-xs text-white/78">{total}</span>
                    <div className="flex h-16 w-full flex-col justify-end overflow-hidden rounded-md bg-white/[0.04]">
                      <div className="bg-hologram-blue/60" style={{ height: `${(day.terms / forecastMax) * 100}%` }} />
                      <div className="bg-hologram-cyan" style={{ height: `${(day.records / forecastMax) * 100}%` }} />
                    </div>
                    <span className={`text-xs ${day.weekday === '오늘' ? 'text-white' : 'text-white/65'}`}>{day.weekday}</span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {!dataLoadError && weakSpots.length > 0 && (
          <section>
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm text-white/70">약점</h2>
              <p className="text-xs text-white/60">이해도·틀린 문제·밀린 복습으로 골랐어요</p>
            </div>
            <ul className="mt-3 flex flex-col gap-1.5">
              {weakSpots.slice(0, 5).map(spot => (
                <li key={`${spot.kind}-${spot.id}`}>
                  <button
                    onClick={() => openPractice(spot.kind === 'record'
                      ? { kind: 'record', recordId: spot.id }
                      : { kind: 'weak', recordIds: [], termIds: [spot.id] })}
                    className="w-full rounded-xl border border-white/[0.06] px-4 py-3 text-left transition-colors hover:border-white/20 hover:bg-white/[0.03]"
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-white">{spot.title}</span>
                      <span className="shrink-0 text-xs text-white/60">{spot.kind === 'term' ? '용어' : '기록'}</span>
                    </span>
                    <span className="mt-1.5 flex flex-wrap gap-1.5">
                      {spot.reasons.map(reason => (
                        <span key={reason} className="rounded-md bg-warning/10 px-2 py-0.5 text-xs text-warning">{reason}</span>
                      ))}
                    </span>
                    {(() => {
                      const roots = weakRootsOf(conceptGraph, spot.kind, spot.id).slice(0, 2);
                      return roots.length > 0 && (
                        <span className="mt-1.5 block text-xs text-white/60">먼저 다질 개념: {roots.map(r => `${r.name} ${r.mastery}%`).join(', ')}</span>
                      );
                    })()}
                  </button>
                </li>
              ))}
            </ul>
            <button
              onClick={practiseWeak}
              className="mt-3 w-full rounded-xl border border-white/15 py-3 text-sm text-white/90 transition-colors hover:bg-white/[0.06]"
            >
              약점 {weakSpots.length}개 모아서 연습하기
            </button>
          </section>
        )}

        <section>
          <h2 className="text-sm text-white/70">학습 진도</h2>
          <div className="mt-3 grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.08]">
            <div className="bg-panel p-4"><p className="text-sm text-white/65">기록</p><p className="mt-1 text-2xl text-white">{notes.length}</p></div>
            <div className="bg-panel p-4"><p className="text-sm text-white/65">평균 이해도</p><p className="mt-1 text-2xl text-white">{average}%</p></div>
            <div className="bg-panel p-4"><p className="text-sm text-white/65">완전히 익힘</p><p className="mt-1 text-2xl text-white">{mastered}</p></div>
          </div>
        </section>

        {dueRecords.length > 0 && (
          <section>
            <h2 className="text-sm text-white/70">복습할 기록</h2>
            <ul className="mt-3 flex flex-col gap-1.5">
              {dueRecords.map(record => (
                <li key={record.id}>
                  <button
                    onClick={() => openPractice({ kind: 'record', recordId: record.id })}
                    className="w-full rounded-xl border border-white/[0.06] px-4 py-3 text-left transition-colors hover:border-white/20 hover:bg-white/[0.03]"
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-white">{record.title}</span>
                      <span className="shrink-0 text-xs text-white/60">{planetName(record.moonId)}</span>
                    </span>
                    {record.summary && <span className="mt-0.5 block truncate text-sm text-white/70">{record.summary}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {/* Outside the sliding (transformed) panel, so the dialog covers the whole window. */}
      {showStats && createPortal(<StatsModal onClose={() => setShowStats(false)} />, document.body)}
    </div>
  );
};
