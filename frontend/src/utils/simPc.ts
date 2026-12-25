// The PC-building simulation's rules: which part goes where, and why not. No drawing here, so the
// board can be drawn in 2D now and in 3D later over the same rules.

export type SlotId = 'cpu' | 'cooler' | 'A1' | 'A2' | 'B1' | 'B2' | 'x16' | 'x1' | 'm2' | 'power';
export type PartId = 'cpu-am5' | 'cpu-lga1700' | 'ram-ddr5-1' | 'ram-ddr5-2' | 'ram-ddr4' | 'paste' | 'cooler' | 'gpu' | 'ssd' | 'psu-300' | 'psu-450' | 'psu-650';
type PartKind = 'cpu' | 'ram' | 'paste' | 'cooler' | 'gpu' | 'ssd' | 'psu';

export interface Part { id: PartId; kind: PartKind; name: string; spec: string }

export const PARTS: Record<PartId, Part> = {
  'cpu-am5': { id: 'cpu-am5', kind: 'cpu', name: '오비트 CPU 7', spec: 'AM5 소켓 · 105 W' },
  'cpu-lga1700': { id: 'cpu-lga1700', kind: 'cpu', name: '노바 CPU 5', spec: 'LGA1700 소켓 · 125 W' },
  'ram-ddr5-1': { id: 'ram-ddr5-1', kind: 'ram', name: '메모리 16GB', spec: 'DDR5' },
  'ram-ddr5-2': { id: 'ram-ddr5-2', kind: 'ram', name: '메모리 16GB (둘째)', spec: 'DDR5' },
  'ram-ddr4': { id: 'ram-ddr4', kind: 'ram', name: '메모리 16GB', spec: 'DDR4' },
  paste: { id: 'paste', kind: 'paste', name: '서멀 그리스', spec: 'CPU 윗면에 얇게 바름' },
  cooler: { id: 'cooler', kind: 'cooler', name: '공랭 쿨러', spec: '그리스가 발려 있지 않은 제품' },
  gpu: { id: 'gpu', kind: 'gpu', name: '코멧 그래픽카드', spec: 'PCIe x16 · 220 W' },
  ssd: { id: 'ssd', kind: 'ssd', name: 'NVMe SSD 1TB', spec: 'M.2 규격' },
  'psu-300': { id: 'psu-300', kind: 'psu', name: '파워 300 W', spec: '정격 출력 300 W' },
  'psu-450': { id: 'psu-450', kind: 'psu', name: '파워 450 W', spec: '정격 출력 450 W' },
  'psu-650': { id: 'psu-650', kind: 'psu', name: '파워 650 W', spec: '정격 출력 650 W' },
};

export const SLOT_NAMES: Record<SlotId, string> = {
  cpu: 'CPU 소켓 (AM5)', cooler: '쿨러 자리', A1: '메모리 슬롯 A1', A2: '메모리 슬롯 A2', B1: '메모리 슬롯 B1', B2: '메모리 슬롯 B2',
  x16: 'PCIe x16 슬롯', x1: 'PCIe x1 슬롯', m2: 'M.2 슬롯', power: '파워 자리',
};

const RAM_SLOTS: SlotId[] = ['A1', 'A2', 'B1', 'B2'];
/** What the chosen parts draw: CPU 105, graphics card 220, the rest about 75. */
export const TOTAL_WATTS = 105 + 220 + 75;
/** Rated output over the total draw that leaves room for short spikes. */
export const HEADROOM = 1.5;

export interface Build { slots: Partial<Record<SlotId, PartId>>; pasted: boolean }
export const EMPTY_BUILD: Build = { slots: {}, pasted: false };

export interface Placement { ok: boolean; message: string; build: Build }

const channel = (slot: SlotId) => slot[0];

/** Tries a part in a slot: the new build when it fits, otherwise the reason it doesn't. */
export function place(build: Build, partId: PartId, slot: SlotId): Placement {
  const part = PARTS[partId];
  const no = (message: string): Placement => ({ ok: false, message, build });
  const yes = (message: string): Placement => ({ ok: true, message, build: { ...build, slots: { ...build.slots, [slot]: partId } } });
  const isRam = RAM_SLOTS.includes(slot);

  if (part.kind === 'paste') {
    if (slot !== 'cpu' && slot !== 'cooler') return no('서멀 그리스는 CPU 윗면과 쿨러 사이의 틈을 메워 열을 옮겨요. CPU 위에 발라야 해요.');
    if (!build.slots.cpu) return no('CPU를 먼저 끼워야 그 위에 그리스를 바를 수 있어요.');
    if (build.slots.cooler) return no('쿨러가 이미 덮고 있어요. 그리스는 쿨러를 달기 전에 발라요.');
    return { ok: true, message: '그리스를 얇게 발랐어요. 이제 CPU의 열이 쿨러로 잘 옮겨 가요.', build: { ...build, pasted: true } };
  }
  // The cooler sits on top of the CPU, so dropping it on the CPU is right too.
  const target = part.kind === 'cooler' && slot === 'cpu' ? 'cooler' : slot;
  if (build.slots[target]) return no('이미 다른 부품이 있는 자리예요.');

  switch (part.kind) {
    case 'cpu':
      if (slot !== 'cpu') return no('CPU는 메인보드의 CPU 소켓에 끼워요.');
      if (partId !== 'cpu-am5') return no('이 CPU는 LGA1700 소켓용이에요. AM5 소켓과는 접점의 배열이 달라서 끼울 수 없어요.');
      return yes('소켓 규격이 맞아요. CPU를 고를 때는 메인보드의 소켓 이름부터 확인하세요.');
    case 'ram': {
      if (!isRam) return no('메모리는 길쭉한 메모리 슬롯(A1~B2)에 끼워요.');
      if (partId === 'ram-ddr4') return no('DDR4는 홈의 위치가 달라서 DDR5 슬롯에 들어가지 않아요.');
      const other = RAM_SLOTS.find(s => build.slots[s]);
      if (!other) return yes('DDR 세대가 맞아요. DDR4와 DDR5는 서로 바꿔 끼울 수 없어요.');
      if (channel(other) === channel(slot)) return no(`${other}와 ${slot}는 같은 채널이에요. 한 채널에 몰면 두 채널을 함께 쓰지 못해 대역폭이 줄어요.`);
      return yes('두 채널에 하나씩 끼워서 듀얼 채널이 됐어요. 실제로 조립할 때는 보통 A2와 B2를 권하지만, 메인보드 설명서를 따르세요.');
    }
    case 'cooler':
      if (target !== 'cooler') return no('쿨러는 열이 많이 나는 CPU 위에 달아요.');
      if (!build.slots.cpu) return no('식힐 CPU가 아직 없어요. CPU부터 끼우세요.');
      if (!build.pasted) return no('CPU와 쿨러 사이에 공기 틈이 남아 열이 잘 옮겨 가지 않아요. 서멀 그리스를 먼저 바르세요.');
      return { ok: true, message: '쿨러를 달았어요. CPU, 그리스, 쿨러 순서를 기억하세요.', build: { ...build, slots: { ...build.slots, cooler: partId } } };
    case 'gpu':
      if (slot === 'x1') return no('x1 슬롯은 짧고 데이터 통로(레인)가 하나뿐이에요. 그래픽카드는 긴 x16 슬롯에 끼워요.');
      if (slot !== 'x16') return no('그래픽카드는 긴 PCIe x16 슬롯에 끼워요.');
      return yes('그래픽카드는 데이터를 많이 주고받아서 통로가 가장 넓은 x16 슬롯을 써요.');
    case 'ssd':
      if (slot !== 'm2') return no('이 SSD는 작고 납작한 M.2 규격이라 M.2 슬롯에 끼워요.');
      return yes('M.2 슬롯에 바로 꽂았어요. 데이터 케이블이 따로 필요 없어요.');
    case 'psu': {
      if (slot !== 'power') return no('파워는 메인보드가 아니라 케이스의 파워 자리에 넣어요.');
      const rated = Number(partId.slice(4));
      if (rated < TOTAL_WATTS) return no(`부품이 쓰는 ${TOTAL_WATTS} W보다 출력이 작아요. 부하가 걸리면 컴퓨터가 꺼질 수 있어요.`);
      if (rated < TOTAL_WATTS * HEADROOM) return no(`합계 ${TOTAL_WATTS} W는 넘지만 여유가 적어요. 그래픽카드의 소비 전력은 순간적으로 크게 튈 수 있어요.`);
      return yes(`합계 ${TOTAL_WATTS} W의 1.5배(${TOTAL_WATTS * HEADROOM} W)보다 커서 여유가 있어요.`);
    }
  }
}

/** Whether every part a mission asks for is in the build. */
export function hasParts(build: Build, parts: PartId[]): boolean {
  const used = new Set<PartId>(Object.values(build.slots));
  return parts.every(id => (id === 'paste' ? build.pasted : used.has(id)));
}
