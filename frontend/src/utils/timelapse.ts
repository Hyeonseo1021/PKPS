// Space time-lapse: the solar system as it grew, from the first note to today. Every day on which
// something happened gets the same screen time, so quiet weeks don't stall the film. Pure, so it
// can be tested; the screen draws the frames.
import { moonGrowth, type GrowthStage } from './moonGrowth.ts';

type NoteLike = { id: string; title: string; moonId: string; createdAt: string; understandingLevel?: number | null; sourceType?: string | null; nextReviewDate?: string | null };
type TermLike = { id: string; planetId: string; createdAt: string };
type PlanetLike = { id: string; name: string; moons: { id: string; name: string }[] };
type DayLike = { date: string; items?: number; seconds?: number };

export interface LapseEvent { day: string; text: string }
export interface LapseMoon { id: string; name: string; stage: GrowthStage }
export interface LapsePlanet { id: string; name: string; moons: LapseMoon[] }
export interface LapseFrame { day: string; planets: LapsePlanet[]; notes: number; terms: number; studyDays: number; events: LapseEvent[] }
export interface Timelapse { days: string[]; frameAt: (index: number) => LapseFrame }

const dayOf = (iso: string) => (iso || '').slice(0, 10);
const valid = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day);

export function buildTimelapse(planets: PlanetLike[], notes: NoteLike[], terms: TermLike[], studyDays: DayLike[]): Timelapse {
  const realNotes = notes.filter(n => n.sourceType !== 'Memo' && valid(dayOf(n.createdAt)));
  const realTerms = terms.filter(t => valid(dayOf(t.createdAt)));
  const studied = studyDays.filter(d => valid(d.date) && ((d.items ?? 0) > 0 || (d.seconds ?? 0) > 0)).map(d => d.date);
  const days = [...new Set([...realNotes.map(n => dayOf(n.createdAt)), ...realTerms.map(t => dayOf(t.createdAt)), ...studied])].sort();
  const planetOfMoon = new Map(planets.flatMap(p => p.moons.map(m => [m.id, p] as const)));

  // What happened on each day, for the ticker: firsts are worth saying.
  const eventsByDay = new Map<string, LapseEvent[]>();
  const say = (day: string, text: string) => { const list = eventsByDay.get(day) ?? []; if (list.length < 3) list.push({ day, text }); eventsByDay.set(day, list); };
  const firstNoteOfPlanet = new Map<string, string>();
  const firstNoteOfMoon = new Map<string, string>();
  for (const n of [...realNotes].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const planet = planetOfMoon.get(n.moonId);
    const day = dayOf(n.createdAt);
    if (planet && !firstNoteOfPlanet.has(planet.id)) { firstNoteOfPlanet.set(planet.id, day); say(day, `${planet.name} 행성에 첫 기록`); }
    else if (!firstNoteOfMoon.has(n.moonId)) {
      const moon = planet?.moons.find(m => m.id === n.moonId);
      if (moon) say(day, `${moon.name} 위성에 착륙`);
    }
    if (!firstNoteOfMoon.has(n.moonId)) firstNoteOfMoon.set(n.moonId, day);
  }

  const frameAt = (index: number): LapseFrame => {
    const day = days[Math.max(0, Math.min(days.length - 1, Math.floor(index)))] ?? '';
    const end = Date.parse(`${day}T23:59:59`);
    const upTo = realNotes.filter(n => dayOf(n.createdAt) <= day);
    const termsUpTo = realTerms.filter(t => dayOf(t.createdAt) <= day);
    const seen = new Set([...upTo.map(n => planetOfMoon.get(n.moonId)?.id), ...termsUpTo.map(t => t.planetId)]);
    const lapsePlanets = planets.filter(p => seen.has(p.id)).map(p => ({
      id: p.id, name: p.name,
      moons: p.moons.filter(m => firstNoteOfMoon.has(m.id) && firstNoteOfMoon.get(m.id)! <= day).map(m => ({
        id: m.id, name: m.name,
        // Growth from the notes there by then (understanding as it is now; its history isn't kept).
        stage: moonGrowth(upTo.filter(n => n.moonId === m.id).map(n => ({ understandingLevel: n.understandingLevel ?? 0, createdAt: n.createdAt, updatedAt: n.createdAt, nextReviewDate: null })), Number.isFinite(end) ? end : Date.now()).stage,
      })),
    }));
    return { day, planets: lapsePlanets, notes: upTo.length, terms: termsUpTo.length, studyDays: studied.filter(d => d <= day).length, events: eventsByDay.get(day) ?? [] };
  };
  return { days, frameAt };
}

export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return y ? `${y}년 ${m}월 ${d}일` : '';
}
