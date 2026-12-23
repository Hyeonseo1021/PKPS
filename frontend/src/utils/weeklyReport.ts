// The weekly mission-control report: what happened over the last seven days and what the
// next seven hold, put together from data the app already has. Pure, so it can be tested.
import type { KnowledgeRecord, Planet, StudyDay, Term } from '../store/appStore.ts';
import type { ConceptGraph } from './concepts.ts';
import { moonGrowth, STAGE_NAMES } from './moonGrowth.ts';
import { buildForecast } from './reviewForecast.ts';
import { findWeakSpots, type WeakSpot } from './weakSpots.ts';
import { missesFromItems } from './spaceEvents.ts';
import type { Achievements } from './achievements.ts';
import { BADGES } from './badges.ts';
import type { Capsule } from './capsules.ts';
import { calibrate } from './confidence.ts';
import { rankOf } from './crew.ts';

const DAY = 24 * 60 * 60 * 1000;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayOf = (now: number) => iso(new Date(now));
/** An ISO time stamp as the local day it fell on. */
const toLocalDay = (stamp: string) => { const t = Date.parse(stamp); return Number.isNaN(t) ? '' : dayOf(t); };
const midnight = (date: string) => { const [y, m, d] = date.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d).getTime(); };

/** The Monday of the week holding `now`: the report shows itself once for each such week. */
export function weekKey(now: number): string {
  const d = new Date(now);
  const back = (d.getDay() + 6) % 7;
  return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back));
}

export interface PlanetWeek { id: string; name: string; newNotes: number; newTerms: number; average: number }
export interface MoonState { id: string; name: string; planet: string; stage: string; cooling: boolean; grew: boolean }
export interface WeeklyReport {
  from: string; to: string;
  studyDays: number; items: number; minutes: number; accuracy: number | null; bestStreakDay: string | null;
  newNotes: number; newTerms: number;
  planets: PlanetWeek[];
  cities: number; settled: number; moons: number;
  cooling: MoonState[]; fresh: MoonState[];
  concepts: number; unmapped: number;
  weak: WeakSpot[];
  reviewsAhead: number; busiest: { weekday: string; count: number } | null;
  exams: { name: string; planet: string; daysLeft: number }[];
  advice: string[];
  quiet: boolean;
  /** Training this week and so far: medals earned this week, capsules opened, the confidence
   *  gauge's verdict so far, the robot's version. Null without the profile's achievements. */
  training: {
    medals: string[];
    capsulesOpened: number; capsulesGrown: number;
    calibration: { verdict: string; rated: number; bias: number } | null;
    robot: string;
    voyages: number; dockings: number; alignments: number;
  } | null;
}

export function buildWeeklyReport(input: {
  planets: Planet[]; records: KnowledgeRecord[]; terms: Term[]; days: StudyDay[];
  graph: ConceptGraph | null; now: number;
  achievements?: Achievements | null; capsules?: Capsule[];
}): WeeklyReport {
  const { planets, records, terms, days, graph, now, achievements = null, capsules = [] } = input;
  const to = dayOf(now);
  const from = dayOf(midnight(to) - 6 * DAY);
  const inWeek = (date?: string | null) => Boolean(date) && date!.slice(0, 10) >= from && date!.slice(0, 10) <= to;

  const week = days.filter(d => d.date >= from && d.date <= to);
  const active = week.filter(d => d.items > 0 || d.sessions > 0 || d.seconds > 0);
  const items = week.reduce((s, d) => s + d.items, 0);
  const correct = week.reduce((s, d) => s + d.correct, 0);
  const best = [...active].sort((a, b) => b.items - a.items)[0];

  const notes = records.filter(r => r.sourceType !== 'Memo');
  const moonPlanet = new Map<string, Planet>();
  for (const p of planets) for (const m of p.moons) moonPlanet.set(m.id, p);

  const planetRows: PlanetWeek[] = planets.map(p => {
    const mine = notes.filter(r => moonPlanet.get(r.moonId)?.id === p.id);
    return {
      id: p.id, name: p.name,
      newNotes: mine.filter(r => inWeek(r.createdAt)).length,
      newTerms: terms.filter(t => t.planetId === p.id && inWeek(t.createdAt)).length,
      average: mine.length ? Math.round(mine.reduce((s, r) => s + (r.understandingLevel || 0), 0) / mine.length) : 0,
    };
  }).filter(p => p.newNotes > 0 || p.newTerms > 0).sort((a, b) => b.newNotes + b.newTerms - a.newNotes - a.newTerms);

  // Moons: how they stand now, and whether they would have stood lower a week ago.
  const weekAgo = midnight(from) - 1;
  const states: MoonState[] = [];
  for (const p of planets) for (const m of p.moons) {
    const mine = records.filter(r => r.moonId === m.id);
    const now_ = moonGrowth(mine, now);
    const before = moonGrowth(mine.filter(r => !r.createdAt || Date.parse(r.createdAt) <= weekAgo), weekAgo);
    states.push({
      id: m.id, name: m.name, planet: p.name, stage: STAGE_NAMES[now_.stage],
      cooling: now_.neglect >= 0.5, grew: now_.stage > before.stage,
    });
  }
  const growthOf = (id: string) => moonGrowth(records.filter(r => r.moonId === id), now).stage;

  const mapped = new Set((graph?.about ?? []).filter(a => a.kind === 'record').map(a => a.id));
  const weak = findWeakSpots(records, terms, missesFromItems(records, terms), now, 3);

  // The next seven days, today (and everything already overdue) left out.
  const forecast = buildForecast(records, terms, now, 8).slice(1);
  const reviewsAhead = forecast.reduce((s, d) => s + d.records + d.terms, 0);
  const busy = [...forecast].sort((a, b) => b.records + b.terms - a.records - a.terms)[0];

  const exams = planets.filter(p => p.examDate).map(p => ({
    name: p.examName || '시험', planet: p.name, daysLeft: Math.round((midnight(p.examDate!) - midnight(to)) / DAY),
  })).filter(e => e.daysLeft >= 0 && e.daysLeft <= 14).sort((a, b) => a.daysLeft - b.daysLeft);

  const cooling = states.filter(s => s.cooling);
  const fresh = states.filter(s => s.grew);
  const newNotes = notes.filter(r => inWeek(r.createdAt)).length;
  const newTerms = terms.filter(t => inWeek(t.createdAt)).length;
  const unmapped = notes.filter(r => !mapped.has(r.id)).length;

  const advice: string[] = [];
  if (exams[0]) advice.push(exams[0].daysLeft === 0
    ? `오늘이 ${exams[0].planet} ${exams[0].name} 날이에요. 행운을 빌어요.`
    : `${exams[0].planet} ${exams[0].name}까지 ${exams[0].daysLeft}일 남았어요. 그 행성 복습을 먼저 챙기세요.`);
  if (cooling[0]) advice.push(`${cooling[0].planet}의 '${cooling[0].name}' 위성이 식어 가요. 밀린 복습 몇 개로 불을 다시 켜 보세요.`);
  if (weak[0]) advice.push(`약점 1순위는 '${weak[0].title}'(${weak[0].reasons.join(', ')})예요. 약점 탐사나 약점 연습으로 다져 보세요.`);
  const gauge = achievements ? calibrate(achievements.confidence) : null;
  if (gauge && gauge.bias < -0.15) advice.push('확실하다고 고른 문제를 자주 틀렸어요. 이번 주엔 확신이 들 때 한 번 더 떠올려 보고 답해 보세요.');
  if (active.length < 3) advice.push('이번 주에 공부한 날이 적었어요. 하루 10분이라도 들르면 위성이 식지 않아요.');
  if (busy && busy.records + busy.terms >= 15) advice.push(`${busy.weekday}요일에 복습이 ${busy.records + busy.terms}개 몰려 있어요. 하루 전에 조금 나눠 두면 편해요.`);
  if (unmapped >= 5) advice.push(`개념이 없는 기록이 ${unmapped}개예요. 지식 별자리에서 '별 찾기'로 이어 두면 약점 원인을 찾기 쉬워져요.`);
  const untouched = states.filter(s => growthOf(s.id) === 0);
  if (advice.length < 2 && untouched[0]) advice.push(`'${untouched[0].name}' 위성은 아직 미개척이에요. 기록 하나로 착륙해 보세요.`);

  return {
    from, to,
    studyDays: active.length, items, minutes: Math.round(week.reduce((s, d) => s + d.seconds, 0) / 60),
    accuracy: items > 0 ? Math.round((correct / items) * 100) : null,
    bestStreakDay: best && best.items > 0 ? best.date : null,
    newNotes, newTerms, planets: planetRows,
    cities: states.filter(s => s.stage === STAGE_NAMES[3]).length,
    settled: states.filter(s => s.stage !== STAGE_NAMES[0]).length,
    moons: states.length,
    cooling, fresh,
    concepts: graph?.concepts.length ?? 0, unmapped,
    weak,
    reviewsAhead, busiest: busy && busy.records + busy.terms > 0 ? { weekday: busy.weekday, count: busy.records + busy.terms } : null,
    exams,
    advice: advice.slice(0, 4),
    quiet: active.length === 0 && newNotes === 0 && newTerms === 0,
    training: achievements ? (() => {
      const names = new Map(BADGES.map(b => [b.id, b.name]));
      const medals = Object.entries(achievements.badges)
        .filter(([id, when]) => names.has(id) && inWeek(toLocalDay(when)))
        .sort(([, a], [, b]) => a.localeCompare(b))
        .map(([id]) => names.get(id)!);
      const opened = capsules.filter(c => c.openedAt && inWeek(toLocalDay(c.openedAt)));
      const cal = calibrate(achievements.confidence);
      return {
        medals,
        capsulesOpened: opened.length, capsulesGrown: opened.filter(c => c.rating === 'better').length,
        calibration: cal ? { verdict: cal.verdict, rated: cal.rated, bias: cal.bias } : null,
        robot: rankOf(achievements.crewPoints).name,
        voyages: achievements.voyages, dockings: achievements.dockings, alignments: achievements.alignments,
      };
    })() : null,
  };
}
