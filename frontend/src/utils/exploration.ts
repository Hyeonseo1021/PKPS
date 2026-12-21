/** The probe: scouting unexplored moons and supplies (study material) for a subject. */
export type SupplyKind = 'paper' | 'video' | 'blog' | 'docs' | 'github';

export const SUPPLY_KINDS: { kind: SupplyKind; label: string }[] = [
  { kind: 'paper', label: '논문' },
  { kind: 'video', label: '강의 영상' },
  { kind: 'blog', label: '블로그' },
  { kind: 'docs', label: '공식 문서' },
  { kind: 'github', label: 'GitHub 예제' },
];
export const kindLabel = (kind: string) => SUPPLY_KINDS.find(k => k.kind === kind)?.label ?? kind;

export interface WeakTarget { kind: 'record' | 'term'; id: string; reasons: string[] }

export type ProbeRequest =
  | { kind: 'moons'; planetId: string }
  | { kind: 'supplies'; planetId: string; moonId: string; kinds: SupplyKind[] }
  | { kind: 'weak'; planetId: string; spots: WeakTarget[] };

export interface MoonCandidate { name: string; why: string; difficulty: number }
export interface FoundSupply {
  kind: SupplyKind; title: string; url: string; source: string; summary: string; meta: string; reason?: string;
}
export interface SavedSupply extends FoundSupply { id: string; moonId: string; done: boolean; addedAt: string }

export interface RepairNote { gap: string; points: string[]; hook: string; question: string; answer: string }
export interface WeakFinding {
  kind: 'record' | 'term'; id: string; title: string; reasons: string[]; moonId: string | null;
  note: RepairNote | null; supplies: FoundSupply[];
  /** Weak concepts that must come first (from the concept map). */
  roots?: { name: string; mastery: number }[];
}

export type ProbeReport =
  | { kind: 'moons'; planet: string; candidates: MoonCandidate[] }
  | { kind: 'weak'; planet: string; spots: WeakFinding[] }
  | { kind: 'supplies'; moon: string; items: FoundSupply[]; failedSources: string[]; emptyKinds: SupplyKind[] };

/** Least time out before the probe turns back, so even a quick answer reads as a trip. */
export const MIN_FLIGHT_MS = 5000;
export const RETURN_MS = 2600;

/** Radio lines heard so far, `elapsed` ms after launch. */
export function flightLog(request: ProbeRequest, names: { planet: string; moon?: string; moonCount: number }, elapsed: number): string[] {
  const lines: [number, string][] = request.kind === 'weak'
    ? [
        [0, `탐사선 발사 · ${names.planet}의 약한 지점 ${request.spots.length}곳으로`],
        [1800, '약점 좌표 확인: 틀린 기록과 헷갈리는 용어'],
        [4000, '막힌 지점 분석 중'],
        [9000, '보강 메모 쓰는 중 (하나씩 꼼꼼히 보고 있어요)'],
        [16000, '가장 약한 곳을 메울 설명 자료를 찾는 중'],
        [35000, '보강할 게 많아요. 곧 돌아와요'],
      ]
    : request.kind === 'moons'
    ? [
        [0, `탐사선 발사 · ${names.planet} 궤도를 벗어나는 중`],
        [1800, '미개척 구역으로 이동 중'],
        [3600, `알려진 위성 ${names.moonCount}개와 지도를 맞춰 보는 중`],
        [6500, '빈 궤도 스캔 중: 아직 아무도 가 보지 않은 주제를 찾고 있어요'],
        [14000, '신호가 약해요. 조금만 더 기다려 주세요 (내 컴퓨터의 AI가 생각하는 중)'],
        [35000, '먼 곳까지 탐사 중이에요. 곧 돌아와요'],
      ]
    : [
        [0, `탐사선 발사 · 위성 ${names.moon ?? ''} 보급로로 출발`],
        [1800, '검색 좌표(검색어) 계산 중'],
        [3800, `보급 기지 수색: ${request.kinds.map(kindLabel).join(' · ')}`],
        [8000, '찾은 보급품을 살펴보고 쓸 만한 것만 싣는 중'],
        [16000, '짐이 많아요. 조금만 더 기다려 주세요'],
        [35000, '먼 기지까지 들르는 중이에요. 곧 돌아와요'],
      ];
  return lines.filter(([at]) => elapsed >= at).map(([, text]) => text);
}

/** Found supplies in the order of the kinds, each kind's own items together. */
export function byKind<T extends { kind: string }>(items: T[]): { kind: SupplyKind; label: string; items: T[] }[] {
  return SUPPLY_KINDS.map(k => ({ ...k, items: items.filter(i => i.kind === k.kind) })).filter(g => g.items.length > 0);
}
