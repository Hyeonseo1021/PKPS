// Presentation practice helpers.

export type Audience = 'peer' | 'professor' | 'beginner' | 'interviewer';

export const AUDIENCES: { value: Audience; label: string; hint: string }[] = [
  { value: 'peer', label: '같은 수업 친구들', hint: '기본 개념은 알고 있어요' },
  { value: 'professor', label: '전공 교수님', hint: '정확성과 깊이를 봐요' },
  { value: 'beginner', label: '처음 듣는 사람', hint: '쉬운 말과 예시가 필요해요' },
  { value: 'interviewer', label: '면접관', hint: '핵심을 짧고 분명하게' },
];

export const TALK_MINUTES = [1, 3, 5, 10];

export interface TalkOutline {
  opening: string;
  points: string[];
  closing: string;
}

export interface TalkReview {
  id: string;
  createdAt: string;
  score: number;
  summary: string;
  strengths: string[];
  missing: string[];
  mistakes: string[];
  structure: string;
  qa: string;
  corrections: string[];
}

export interface TalkHistoryItem {
  id: string;
  createdAt: string;
  title: string;
  minutes: number;
  seconds: number;
  score: number;
}

export const formatClock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** How the talk length compares with the target: within 15% (at least 20 s) counts as on time. */
export function timeVerdict(seconds: number, minutes: number): { label: string; onTime: boolean } {
  const target = minutes * 60;
  const slack = Math.max(20, target * 0.15);
  const diff = seconds - target;
  if (Math.abs(diff) <= slack) return { label: '시간 딱 맞음', onTime: true };
  return diff < 0
    ? { label: `${formatClock(-diff)} 짧음`, onTime: false }
    : { label: `${formatClock(diff)} 넘김`, onTime: false };
}
