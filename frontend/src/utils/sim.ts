// Simulation results: the score, and how a simulation is kept as a note.
import type { KnowledgeRecord } from '../store/appStore.ts';
import { scoreFromResults } from './practice.ts';
import type { Simulation } from './simCatalog.ts';
import { GOALS, RIG_SIM, type GoalId, type LogLine } from './simRig.ts';

export const SIM_SOURCE = 'Simulation';

/** The simulation a note came from, or null for any other note. */
export function simIdOf(record: { sourceType?: string | null; sourceMetadata?: string | null }): string | null {
  if (record.sourceType !== SIM_SOURCE) return null;
  try {
    const data: unknown = JSON.parse(record.sourceMetadata || '{}');
    const id = data && typeof data === 'object' && 'simId' in data ? data.simId : null;
    return typeof id === 'string' ? id : null;
  } catch { return null; }
}

/** The note a result belongs to: the one it was made from or opened from, or this moon's note of the same simulation. */
export function noteForSim(records: KnowledgeRecord[], sim: Pick<Simulation, 'id' | 'recordId'>, moonId: string, recordId?: string): KnowledgeRecord | null {
  if (sim.recordId) return records.find(r => r.id === sim.recordId) ?? null;
  const same = records.filter(r => r.moonId === moonId && simIdOf(r) === sim.id);
  return same.find(r => r.id === recordId) ?? same[0] ?? null;
}

/** 1~5 from the missions done right the first time; 4 and up clears the note from the weak spots. */
export function simResult(total: number, missed: number) {
  const correct = Math.max(0, total - missed);
  const score = scoreFromResults(correct, total) ?? 1;
  return { correct, total, score, passed: score >= 4 };
}

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The body of a new record: what each mission taught, the missed ones marked. */
export function simNote(sim: Simulation, moonId: string, missed: string[], score: number) {
  const items = sim.missions.map(m => `<li><strong>${escape(m.title)}</strong>: ${escape(m.concept)}${missed.includes(m.id) ? ' <em>(이번에 헷갈림)</em>' : ''}</li>`);
  return {
    moonId,
    title: `${sim.title} 시뮬레이션`,
    summary: sim.goal,
    content: `<p>시뮬레이션 실험실에서 직접 해 보며 배운 내용이에요.</p><ul>${items.join('')}</ul>`,
    tags: ['시뮬레이션', sim.title],
    understandingLevel: (score - 1) * 25,
    sourceType: SIM_SOURCE,
    sourceMetadata: JSON.stringify({ simId: sim.id }),
  };
}

/** The note of a session with the running PC: what was brought about and what it showed. */
export function rigNote(reached: GoalId[], log: LogLine[], moonId: string) {
  const items = GOALS.filter(g => reached.includes(g.id)).map(g => `<li><strong>${escape(g.title)}</strong>: ${escape(g.learned)}</li>`);
  const events = [...log].reverse().map(line => `<li>${escape(line.text)}</li>`);
  return {
    moonId,
    title: `${RIG_SIM.title} 시뮬레이션`,
    summary: 'PC를 직접 조립하고 켜서 온도, 전력, 코어, 메모리가 속도에 어떻게 얽히는지 확인했다.',
    content: `<p>시뮬레이션 실험실에서 직접 일으켜 본 일이에요.</p><ul>${items.join('')}</ul><h3>있었던 일</h3><ol>${events.join('')}</ol>`,
    tags: ['시뮬레이션', RIG_SIM.title],
    understandingLevel: Math.round((100 * reached.length) / GOALS.length),
    sourceType: SIM_SOURCE,
    sourceMetadata: JSON.stringify({ simId: RIG_SIM.id }),
  };
}
