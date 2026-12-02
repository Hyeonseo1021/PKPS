import type { KnowledgeRecord, Planet } from '../store/appStore.ts';
import { getReviewDueType } from './reviewSchedule.ts';

export interface PlanetTelemetry {
  id: string;
  name: string;
  moonCount: number;
  recordCount: number;
  dueCount: number;
  averageUnderstanding: number | null;
}

export interface Telemetry {
  planetCount: number;
  moonCount: number;
  recordCount: number;
  dueCount: number;
  activeMoonCount: number;
  averageUnderstanding: number | null;
  masteryCount: number;
  planets: PlanetTelemetry[];
}

const averageUnderstanding = (records: KnowledgeRecord[]): number | null =>
  records.length === 0
    ? null
    : Math.round(records.reduce((sum, record) => sum + record.understandingLevel, 0) / records.length);

export function buildTelemetry(planets: Planet[], records: KnowledgeRecord[], now: number): Telemetry {
  const moonIds = new Set(planets.flatMap(planet => planet.moons.map(moon => moon.id)));
  const activeMoonIds = new Set(records.filter(record => moonIds.has(record.moonId)).map(record => record.moonId));
  const dueIds = new Set(records.filter(record => getReviewDueType(record, now) !== null).map(record => record.id));
  const planetStats = planets.map(planet => {
    const ids = new Set(planet.moons.map(moon => moon.id));
    const planetRecords = records.filter(record => ids.has(record.moonId));
    return {
      id: planet.id,
      name: planet.name,
      moonCount: planet.moons.length,
      recordCount: planetRecords.length,
      dueCount: planetRecords.filter(record => dueIds.has(record.id)).length,
      averageUnderstanding: averageUnderstanding(planetRecords),
    };
  });

  return {
    planetCount: planets.length,
    moonCount: moonIds.size,
    recordCount: records.length,
    dueCount: dueIds.size,
    activeMoonCount: activeMoonIds.size,
    averageUnderstanding: averageUnderstanding(records),
    masteryCount: records.filter(record => (record.reviewStage ?? 0) >= 4).length,
    planets: planetStats,
  };
}
