// A simulation made from a note: what the backend sends, turned into missions.
import { josa } from './josa.ts';
import type { NoteMadeSimulation } from './simCatalog.ts';
import { formulaById, formulaMissions } from './simFormula.ts';

export interface NotePart { name: string; place: string; why: string }
/** `what` happens in the step, and `why` it comes after the one before. */
export interface NoteStep { name: string; what: string; why: string }
export interface NoteCase { scene: string; answer: string; why: string }
export interface NoteSimulationReply {
  recordId: string;
  title: string;
  moonId: string;
  simulation: { kind: 'formula'; formula: string } | { kind: 'place'; title: string; parts: NotePart[] }
    | { kind: 'flow'; title: string; steps: NoteStep[] } | { kind: 'scenario'; title: string; cases: NoteCase[] } | null;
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
export function simulationFromNote(reply: NoteSimulationReply, rand: () => number = Math.random): NoteMadeSimulation | null {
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
  if (made?.kind === 'flow' && made.steps.length >= 2) {
    const steps = made.steps;
    return {
      ...base, kind: 'flow', title: made.title, goal: '무엇이 먼저이고 무엇이 다음인지 익혀요.', steps,
      choices: shuffled(steps.map((_, i) => i), rand),
      // The last step has nothing left to be confused with, so it goes in by itself.
      missions: steps.slice(0, -1).map((s, i) => ({
        id: `step-${i}`, step: i, title: i ? `${i + 1}번째 단계` : '첫 단계',
        task: i ? `‘${steps[i - 1].name}’ 다음에는 무엇이 올까요?` : '이 과정은 무엇으로 시작할까요?',
        concept: i ? `‘${steps[i - 1].name}’ 다음은 ‘${s.name}’. ${s.why}` : `‘${s.name}’부터 시작한다. ${sentence(s.what)}`,
      })),
    };
  }
  if (made?.kind === 'scenario' && made.cases.length >= 2) {
    const cases = made.cases;
    return {
      ...base, kind: 'scenario', title: made.title, goal: '상황에 맞는 대응을 골라 봐요.', cases,
      missions: shuffled(cases.map((_, i) => i), rand).map((at, i) => ({
        id: `case-${at}`, case: at, title: `상황 ${i + 1}`, task: '이 상황에서는 어떻게 할까요?',
        // The right one among two others, which are right in other cases of the same note.
        options: shuffled([at, ...shuffled(cases.map((_, j) => j).filter(j => j !== at), rand).slice(0, 2)], rand),
        concept: `${sentence(cases[at].scene)} → ${sentence(cases[at].answer)} ${cases[at].why}`,
      })),
    };
  }
  return null;
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** Whether a step comes now; both are indexes into the steps, which are in order. */
export function judgeStep(steps: NoteStep[], now: number, picked: number): { ok: boolean; message: string } {
  if (picked === now) return { ok: true, message: now ? steps[now].why : sentence(steps[now].what) };
  return { ok: false, message: now ? `‘${steps[picked].name}’ 단계는 더 뒤에 와요. ‘${steps[now - 1].name}’ 바로 다음을 생각해 보세요.` : `‘${steps[picked].name}’ 단계 전에 먼저 일어나는 일이 있어요.` };
}

/** Whether an answer fits a case. A wrong one is shown where it would have been right. */
export function judgeCase(cases: NoteCase[], now: number, picked: number): { ok: boolean; message: string } {
  if (picked === now) return { ok: true, message: cases[now].why };
  return { ok: false, message: `이 상황에는 ‘${cases[now].answer}’ 쪽이 맞아요. ${sentence(cases[now].why)} 고른 답은 이런 상황에 맞아요: ${sentence(cases[picked].scene)}` };
}

/** Whether a part belongs in a place (both are indexes into the parts). */
export function judgePlace(parts: NotePart[], part: number, place: number): { ok: boolean; message: string } {
  return part === place
    ? { ok: true, message: parts[part].why }
    : { ok: false, message: `‘${parts[place].place}’에는 다른 것이 들어가요. ${josa(parts[part].name, '이/가')} 하는 일을 다시 떠올려 보세요.` };
}
