// A simulation made from a note: what the backend sends, turned into missions.
import { josa } from './josa.ts';
import type { FormulaSimulation, PlaceSimulation } from './simCatalog.ts';
import { formulaById, formulaMissions } from './simFormula.ts';

export interface NotePart { name: string; place: string; why: string }
export interface NoteSimulationReply {
  recordId: string;
  title: string;
  moonId: string;
  simulation: { kind: 'formula'; formula: string } | { kind: 'place'; title: string; parts: NotePart[] } | null;
}

function shuffled<T>(list: T[], rand: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Null when the note suits no simulation (or names a formula this version doesn't know). */
export function simulationFromNote(reply: NoteSimulationReply, rand: () => number = Math.random): FormulaSimulation | PlaceSimulation | null {
  const made = reply.simulation;
  const base = { id: `note:${reply.recordId}`, recordId: reply.recordId, subject: reply.title };
  if (made?.kind === 'formula') {
    const formula = formulaById(made.formula);
    return formula && { ...base, kind: 'formula', title: formula.title, goal: `${josa(formula.output.name, '이/가')} 무엇에 따라 어떻게 바뀌는지 익혀요.`, formula, missions: formulaMissions(formula) };
  }
  if (made?.kind === 'place' && made.parts.length >= 2) {
    const parts = shuffled(made.parts, rand);
    return {
      ...base, kind: 'place', title: made.title, goal: '요소마다 맡은 역할을 찾아 줘요.', parts,
      places: shuffled(parts.map((_, i) => i), rand),
      // The last one would have a single empty place left, so it goes in by itself.
      missions: parts.slice(0, -1).map((p, i) => ({ id: `part-${i}`, part: i, title: p.name, task: `${josa(p.name, '을/를')} 알맞은 자리에 놓으세요.`, concept: p.why.startsWith(p.place) ? p.why : `${p.place}. ${p.why}` })),
    };
  }
  return null;
}

/** Whether a part belongs in a place (both are indexes into the parts). */
export function judgePlace(parts: NotePart[], part: number, place: number): { ok: boolean; message: string } {
  return part === place
    ? { ok: true, message: parts[part].why }
    : { ok: false, message: `‘${parts[place].place}’에는 다른 것이 들어가요. ${josa(parts[part].name, '이/가')} 하는 일을 다시 떠올려 보세요.` };
}
