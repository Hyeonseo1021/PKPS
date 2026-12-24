// What the medals count, kept on the profile in the database (backups, another computer).
// Before, these lived in this computer's local storage; `localAchievements` gathers them once
// so they can be brought over.
import type { Totals } from './confidence.ts';

export type CounterKey = 'voyages' | 'repairs' | 'alignments';
export interface Achievements {
  crewPoints: number; voyages: number; repairs: number; alignments: number;
  confidence: Totals;
  /** Medal id -> the day it was earned. "_seeded" marks that the first quiet hand-out happened. */
  badges: Record<string, string>;
}

export const SEEDED = '_seeded';
export const importedKey = (profileId: string) => `pkps.achievements.imported.${profileId}`;

/** The old local-storage values for a profile, in the shape the import takes. */
export function localAchievements(profileId: string, read: (key: string) => string | null): Achievements {
  const num = (key: string) => Number(read(key)) || 0;
  const json = <T,>(key: string, fallback: T): T => {
    try { const raw = read(key); return raw ? { ...fallback, ...JSON.parse(raw) } : fallback; } catch { return fallback; }
  };
  const empty = { n: 0, correct: 0 };
  return {
    crewPoints: num(`pkps.crew.${profileId}`),
    voyages: num(`pkps.voyages.${profileId}`),
    // Docking, which repair calls replaced, kept its count here before it moved to the profile.
    repairs: num(`pkps.dockings.${profileId}`),
    alignments: num(`pkps.alignments.${profileId}`),
    confidence: json<Totals>(`pkps.confidence.${profileId}`, { sure: empty, maybe: empty, guess: empty }),
    badges: json<Record<string, string>>(`pkps.badges.${profileId}`, {}),
  };
}

export const hasLocalData = (a: Achievements) =>
  a.crewPoints + a.voyages + a.repairs + a.alignments > 0
  || Object.values(a.confidence).some(l => l.n > 0) || Object.keys(a.badges).length > 0;
