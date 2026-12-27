// What can be simulated: the built-in ones, and the kinds made from a note (simNote.ts). Each simulation's missions and the note it leaves. The rules and formulas
// live in simPc.ts and simCircuit.ts.
import type { Circuit } from './simCircuit.ts';
import type { Formula, FormulaMission } from './simFormula.ts';
import type { NoteCase, NotePart, NoteStep } from './simNote.ts';
import type { PartId } from './simPc.ts';

interface MissionBase { id: string; title: string; task: string; concept: string }

export interface AssembleMission extends MissionBase {
  /** Parts on the table, and the ones that must end up in the build. */
  tray: PartId[];
  goal: PartId[];
}

export interface AdjustMission extends MissionBase {
  kind: 'adjust';
  start: Circuit;
  target: { amps: number } | { maxWatts: number };
}

/** Guess first, then watch what really happens. */
export interface PredictMission extends MissionBase {
  kind: 'predict';
  start: Circuit;
  after: Circuit;
  options: string[];
  answer: number;
  explain: string;
}

export type ExploreMission = AdjustMission | PredictMission;

export interface PlaceMission extends MissionBase { part: number }
/** Which step comes now (an index into the steps, which are in order). */
export interface FlowMission extends MissionBase { step: number }
/** What to do in one of the cases; `options` are indexes of the cases whose answers are offered. */
export interface ScenarioMission extends MissionBase { case: number; options: number[] }

interface SimulationBase {
  id: string; title: string; subject: string; goal: string;
  /** The note it was made from; its result goes there. */
  recordId?: string;
}
export type FormulaSimulation = SimulationBase & { kind: 'formula'; formula: Formula; missions: FormulaMission[] };
/** Parts to put where they belong; `places` is the order the places are shown in. */
export type PlaceSimulation = SimulationBase & { kind: 'place'; parts: NotePart[]; places: number[]; missions: PlaceMission[] };
/** Steps to put in order; `choices` is the order they are offered in. */
export type FlowSimulation = SimulationBase & { kind: 'flow'; steps: NoteStep[]; choices: number[]; missions: FlowMission[] };
export type ScenarioSimulation = SimulationBase & { kind: 'scenario'; cases: NoteCase[]; missions: ScenarioMission[] };
/** The kinds the AI fills in from a note. */
export type NoteMadeSimulation = FormulaSimulation | PlaceSimulation | FlowSimulation | ScenarioSimulation;
export type Simulation =
  | (SimulationBase & { kind: 'assemble'; missions: AssembleMission[] })
  | (SimulationBase & { kind: 'explore'; missions: ExploreMission[] })
  | NoteMadeSimulation;

const base: Circuit = { volts: 5, ohms: 250, second: null };

export const SIMULATIONS: Simulation[] = [
  {
    id: 'pc-build', kind: 'assemble', title: 'PC 조립', subject: '컴퓨터 하드웨어',
    goal: '부품마다 맞는 자리와 규격이 있는 이유를 익혀요.',
    missions: [
      { id: 'cpu', title: 'CPU 끼우기', task: '이 메인보드의 소켓은 AM5예요. 맞는 CPU를 골라 끼우세요.', tray: ['cpu-lga1700', 'cpu-am5'], goal: ['cpu-am5'],
        concept: 'CPU와 메인보드는 소켓 규격이 같아야 한다.' },
      { id: 'ram', title: '메모리 고르기', task: '이 메인보드는 DDR5 메모리를 써요. 맞는 메모리를 골라 한 개만 끼우세요.', tray: ['ram-ddr4', 'ram-ddr5-1'], goal: ['ram-ddr5-1'],
        concept: 'DDR4와 DDR5는 홈의 위치가 달라 서로 바꿔 끼울 수 없다.' },
      { id: 'dual', title: '듀얼 채널 만들기', task: '두 번째 메모리를 끼워 듀얼 채널을 만드세요. 슬롯 이름의 알파벳이 채널이에요.', tray: ['ram-ddr5-2'], goal: ['ram-ddr5-2'],
        concept: '메모리 두 개를 서로 다른 채널에 하나씩 끼우면 두 채널을 함께 써서 대역폭이 늘어난다.' },
      { id: 'cooler', title: 'CPU 식히기', task: 'CPU는 열이 많이 나요. 두 가지를 알맞은 순서로 써서 쿨러를 다세요.', tray: ['cooler', 'paste'], goal: ['paste', 'cooler'],
        concept: '서멀 그리스는 CPU와 쿨러 사이의 공기 틈을 메워 열을 잘 옮긴다. 쿨러를 달기 전에 바른다.' },
      { id: 'cards', title: '그래픽카드와 SSD 끼우기', task: '그래픽카드와 SSD를 각각 알맞은 슬롯에 끼우세요.', tray: ['gpu', 'ssd'], goal: ['gpu', 'ssd'],
        concept: '그래픽카드는 통로가 넓은 PCIe x16 슬롯에, NVMe SSD는 M.2 슬롯에 끼운다.' },
      { id: 'power', title: '파워 고르기', task: 'CPU 105 W, 그래픽카드 220 W, 나머지 75 W를 써요. 합계의 1.5배를 넘는 파워를 고르세요.', tray: ['psu-450', 'psu-300', 'psu-650'], goal: ['psu-650'],
        concept: '파워의 정격 출력은 부품이 쓰는 전력의 합계보다 넉넉해야 한다. 순간적으로 전력이 튈 수 있기 때문이다.' },
    ],
  },
  {
    id: 'circuit', kind: 'explore', title: '전기 회로', subject: '물리 · 전기',
    goal: '전압, 전류, 저항, 전력이 서로 어떻게 움직이는지 익혀요.',
    missions: [
      { id: 'ohm', kind: 'adjust', title: '전류 맞추기', task: '전압은 5 V예요. 20 mA(0.02 A)가 흐르도록 저항을 정하고 측정하세요.', start: { ...base, ohms: 500 }, target: { amps: 0.02 },
        concept: '옴의 법칙: 전압 = 전류 × 저항. 전압이 같으면 저항이 클수록 전류가 작다.' },
      { id: 'volts', kind: 'predict', title: '전압을 두 배로', task: '저항은 그대로 두고 전압을 5 V에서 10 V로 올리면 전류는 어떻게 될까요?', start: base, after: { ...base, volts: 10 },
        options: ['그대로예요', '두 배가 돼요', '절반이 돼요'], answer: 1, explain: '20 mA에서 40 mA로 두 배가 됐어요. 저항이 같으면 전류는 전압에 비례해요.',
        concept: '저항이 같으면 전류는 전압에 비례한다.' },
      { id: 'series', kind: 'predict', title: '저항을 직렬로 더하기', task: '250 Ω 저항 하나를 직렬로 더 이으면 전류는 어떻게 될까요?', start: base, after: { ...base, second: { ohms: 250, join: 'series' } },
        options: ['두 배가 돼요', '그대로예요', '절반이 돼요'], answer: 2, explain: '전류가 두 저항을 차례로 지나서 합성 저항이 500 Ω이 됐어요. 전류는 20 mA에서 10 mA로 줄었어요.',
        concept: '직렬 합성 저항은 각 저항의 합이다. 저항을 더할수록 전류가 줄어든다.' },
      { id: 'parallel', kind: 'predict', title: '저항을 병렬로 더하기', task: '이번에는 250 Ω 저항 하나를 병렬로 이으면 전지에서 나오는 전체 전류는 어떻게 될까요?', start: base, after: { ...base, second: { ohms: 250, join: 'parallel' } },
        options: ['두 배가 돼요', '절반이 돼요', '그대로예요'], answer: 0, explain: '전류가 흐를 길이 하나 더 생겨서 합성 저항이 125 Ω이 됐어요. 전체 전류는 20 mA에서 40 mA로 늘었어요.',
        concept: '병렬로 이으면 길이 늘어나 합성 저항은 줄고 전체 전류는 늘어난다.' },
      { id: 'power', kind: 'adjust', title: '저항 지키기', task: '이 저항은 0.25 W까지 버텨요. 5 V에서 버틸 수 있는 가장 작은 저항을 찾아 측정하세요.', start: { ...base, ohms: 50 }, target: { maxWatts: 0.25 },
        concept: '전력 = 전압 × 전류. 저항마다 견딜 수 있는 전력이 정해져 있다.' },
    ],
  },
];

export const simulationById = (id: string | null | undefined) => SIMULATIONS.find(s => s.id === id) ?? null;
