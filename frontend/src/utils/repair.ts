// Real-world problem (code name: repair): a situation from the subject, solved with what one note says.

export interface RepairCall {
  callId: string; recordId: string; title: string; moonId: string; moon: string; planetId: string; language: string;
  report: string; ask: string; concept: string;
}

export type RepairVerdict = 'good' | 'partly' | 'no';

export interface RepairResult {
  verdict: RepairVerdict; reason: string; correct: boolean; passed: boolean; score: number;
  answer: string; why: string; concept: string; recordId: string; repairs: number | null;
}

export const VERDICT: Record<RepairVerdict, { title: string; tone: string; note: string }> = {
  good: { title: '정확해요!', tone: 'text-emerald-300', note: '이 기록의 복습 일정에 좋은 결과로 반영했어요.' },
  partly: { title: '방향은 맞아요', tone: 'text-amber-200', note: '맞은 걸로 쳤어요. 모범 답과 비교해 빠진 이유를 채워 보세요.' },
  no: { title: '다시 볼 부분이 있어요', tone: 'text-rose-300', note: '이 기록을 약점 목록에 올렸어요. 모범 답을 보고 기록을 한 번 더 읽어 보세요.' },
};

/** What goes to today's study history: one item, right when the repair held. */
export const sessionOf = (result: RepairResult, seconds: number) =>
  ({ total: 1, correct: result.passed ? 1 : 0, seconds: Math.max(0, Math.min(86_400, Math.round(seconds))) });
