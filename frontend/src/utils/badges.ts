// Voyage medals: earned from what the app already keeps (notes, moons, streaks, the concept map,
// capsules, the training robot, voyages, games). Pure, so it can be tested; the medal case and
// the "new medal" notice read it.

export interface BadgeContext {
  notes: number; terms: number; cities: number; streak: number; studyMinutes: number;
  concepts: number; crossLinks: number; capsulesBuried: number; capsulesGrown: number;
  robotPoints: number; voyages: number; defenseBest: number; dockings: number; alignments: number;
  calibratedRated: number; calibratedBias: number | null;
}

export type BadgeGroup = '기록' | '항해' | '별자리' | '훈련';
export interface Badge { id: string; name: string; desc: string; group: BadgeGroup; goal: number; value: (c: BadgeContext) => number }

export const BADGES: Badge[] = [
  { id: 'first-landing', name: '첫 착륙', desc: '기록을 처음 남겼어요', group: '기록', goal: 1, value: c => c.notes },
  { id: 'archivist-10', name: '기록 수집가', desc: '기록 10개', group: '기록', goal: 10, value: c => c.notes },
  { id: 'archivist-50', name: '우주 도서관', desc: '기록 50개', group: '기록', goal: 50, value: c => c.notes },
  { id: 'glossary-50', name: '용어 사전', desc: '용어 카드 50장', group: '기록', goal: 50, value: c => c.terms },
  { id: 'city-1', name: '첫 도시', desc: '위성 하나를 도시로 키웠어요', group: '기록', goal: 1, value: c => c.cities },
  { id: 'city-5', name: '도시 연합', desc: '도시가 된 위성 5개', group: '기록', goal: 5, value: c => c.cities },
  { id: 'streak-3', name: '사흘 연속 항해', desc: '3일 연속 공부', group: '항해', goal: 3, value: c => c.streak },
  { id: 'streak-7', name: '일주일 항해', desc: '7일 연속 공부', group: '항해', goal: 7, value: c => c.streak },
  { id: 'streak-30', name: '한 달 항해', desc: '30일 연속 공부', group: '항해', goal: 30, value: c => c.streak },
  { id: 'hours-10', name: '10시간 비행', desc: '최근 공부 시간 10시간', group: '항해', goal: 600, value: c => c.studyMinutes },
  { id: 'voyage-1', name: '첫 집중 항해', desc: '집중 항해를 끝까지 마쳤어요', group: '항해', goal: 1, value: c => c.voyages },
  { id: 'voyage-20', name: '장거리 항해사', desc: '집중 항해 20번', group: '항해', goal: 20, value: c => c.voyages },
  { id: 'stars-10', name: '별 10개', desc: '개념 지도의 별 10개', group: '별자리', goal: 10, value: c => c.concepts },
  { id: 'stars-50', name: '은하수', desc: '개념 지도의 별 50개', group: '별자리', goal: 50, value: c => c.concepts },
  { id: 'gold-link', name: '황금 다리', desc: '다른 과목을 잇는 연결이 생겼어요', group: '별자리', goal: 1, value: c => c.crossLinks },
  { id: 'alignment-1', name: '행성 직렬 관측', desc: '두 과목을 잇는 질문에 답했어요', group: '별자리', goal: 1, value: c => c.alignments },
  { id: 'capsule-buried', name: '첫 캡슐', desc: '미래의 나에게 질문을 묻었어요', group: '별자리', goal: 1, value: c => c.capsulesBuried },
  { id: 'capsule-grown', name: '자란 나', desc: '캡슐을 열어 보니 그때보다 잘 알았어요', group: '별자리', goal: 1, value: c => c.capsulesGrown },
  { id: 'robot-v1', name: '로봇 정비사', desc: '훈련 로봇을 v1.0으로', group: '훈련', goal: 16, value: c => c.robotPoints },
  { id: 'robot-v4', name: '수석 정비사', desc: '훈련 로봇을 v4.0으로', group: '훈련', goal: 85, value: c => c.robotPoints },
  { id: 'defense-15', name: '방어 사령관', desc: '소행성 방어전 15개 격추', group: '훈련', goal: 15, value: c => c.defenseBest },
  { id: 'docking-1', name: '첫 도킹', desc: '도킹 작전을 성공했어요', group: '훈련', goal: 1, value: c => c.dockings },
  { id: 'calibrated', name: '정확한 감', desc: '확신도 30개 이상, 감이 정확한 편', group: '훈련', goal: 30,
    value: c => (c.calibratedBias !== null && Math.abs(c.calibratedBias) <= 0.1 ? c.calibratedRated : Math.min(c.calibratedRated, 29)) },
];

export interface BadgeState { badge: Badge; value: number; earned: boolean; progress: number }

export function badgeStates(ctx: BadgeContext): BadgeState[] {
  return BADGES.map(badge => {
    const value = Math.max(0, badge.value(ctx));
    return { badge, value, earned: value >= badge.goal, progress: Math.min(1, value / badge.goal) };
  });
}

/** Medals earned now that were not in the saved list (to announce), and the list to save. */
export function newlyEarned(states: BadgeState[], saved: Record<string, string>, nowIso: string): { fresh: Badge[]; next: Record<string, string> } {
  const next = { ...saved };
  const fresh: Badge[] = [];
  for (const s of states) {
    if (s.earned && !next[s.badge.id]) {
      next[s.badge.id] = nowIso;
      fresh.push(s.badge);
    }
  }
  return { fresh, next };
}

export const badgesKey = (profileId: string) => `pkps.badges.${profileId}`;
export const voyagesKey = (profileId: string) => `pkps.voyages.${profileId}`;
export const dockingsKey = (profileId: string) => `pkps.dockings.${profileId}`;
export const alignmentsKey = (profileId: string) => `pkps.alignments.${profileId}`;

/** Adds one to a counter kept for the medals (voyages, dockings, alignments) and tells the medal watcher. */
export function countForBadges(key: string) {
  try { localStorage.setItem(key, String((Number(localStorage.getItem(key)) || 0) + 1)); } catch { /* not kept */ }
  window.dispatchEvent(new Event('pkps:progress'));
}
