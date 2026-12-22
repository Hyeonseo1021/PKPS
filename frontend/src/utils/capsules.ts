// Time capsules: questions for your future self about a note, opened weeks later.

export type CapsuleRating = 'better' | 'same' | 'forgot';
export interface Capsule {
  id: string; recordId: string; recordTitle: string; moonId: string;
  question: string; createdAt: string; opensAt: string; openedAt: string | null;
  answerNow: string | null; rating: CapsuleRating | null; due: boolean;
  /** Sealed until opened. */
  answerThen?: string; noteThen?: string;
}
export interface OpenedCapsule extends Capsule { noteNow: string | null }

export const ARRIVALS = [
  { days: 14, label: '2주 뒤' },
  { days: 30, label: '한 달 뒤' },
  { days: 90, label: '세 달 뒤' },
] as const;

export const RATINGS: { rating: CapsuleRating; label: string; note: string }[] = [
  { rating: 'better', label: '그때보다 잘 알아요', note: '자랐어요' },
  { rating: 'same', label: '비슷해요', note: '그대로예요' },
  { rating: 'forgot', label: '잊어버렸어요', note: '복습이 필요해요' },
];

export const QUESTION_IDEAS = ['이걸 왜 이렇게 하지?', '다른 것과 뭐가 달라?', '예를 하나 들면?', '이게 없으면 무슨 일이 생겨?'];

const DAY = 24 * 60 * 60 * 1000;
const dayStart = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

/** "오늘 도착", "3일 뒤 도착", or the date for far ones. */
export function arrivalText(opensAt: string, now: number): string {
  const at = Date.parse(opensAt);
  if (!at || at <= now) return '도착했어요';
  const days = Math.round((dayStart(at) - dayStart(now)) / DAY);
  if (days <= 0) return '오늘 도착';
  if (days <= 31) return `${days}일 뒤 도착`;
  const d = new Date(at);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 도착`;
}

/** How long ago it was buried, for "그때의 나": "2주 전", "한 달 전"… */
export function agoText(createdAt: string, now: number): string {
  const days = Math.max(0, Math.round((now - Date.parse(createdAt)) / DAY));
  if (days < 1) return '오늘';
  if (days < 7) return `${days}일 전`;
  if (days < 30) return `${Math.round(days / 7)}주 전`;
  if (days < 365) { const months = Math.round(days / 30); return months === 1 ? '한 달 전' : `${months}달 전`; }
  return `${Math.round(days / 365)}년 전`;
}

export function groupCapsules(all: Capsule[]) {
  return {
    arrived: all.filter(c => c.due),
    waiting: all.filter(c => !c.due && !c.openedAt).sort((a, b) => a.opensAt.localeCompare(b.opensAt)),
    opened: all.filter(c => c.openedAt).sort((a, b) => (b.openedAt ?? '').localeCompare(a.openedAt ?? '')),
  };
}
