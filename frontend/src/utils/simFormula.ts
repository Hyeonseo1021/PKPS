// The formulas a note's simulation can be about. Each is a constant times powers of its inputs, so
// one screen and one judge serve them all. The AI only picks an id (backend simulation_service.FORMULAS).
import { josa } from './josa.ts';

export interface FormulaInput { key: string; name: string; unit: string; min: number; max: number; step: number; start: number; power: 1 | 2 | -1 }
export interface Formula {
  id: string;
  title: string;
  /** As people write it. */
  expression: string;
  output: { name: string; unit: string };
  constant: number;
  inputs: FormulaInput[];
  /** The value of the first input that the last mission is looking for. */
  goal: number;
}
export type Values = Record<string, number>;

const input = (key: string, name: string, unit: string, power: 1 | 2 | -1, start: number, max: number, step: number): FormulaInput =>
  ({ key, name, unit, power, start, min: step, max, step });

export const FORMULAS: Formula[] = [
  {
    id: 'ohm', title: '옴의 법칙', expression: '전류 = 전압 ÷ 저항', output: { name: '전류', unit: 'A' }, constant: 1, goal: 4,
    inputs: [input('r', '저항', 'Ω', -1, 10, 30, 1), input('v', '전압', 'V', 1, 6, 24, 1)],
  },
  {
    id: 'power', title: '전력', expression: '전력 = 전압 × 전류', output: { name: '전력', unit: 'W' }, constant: 1, goal: 9,
    inputs: [input('v', '전압', 'V', 1, 5, 24, 1), input('i', '전류', 'A', 1, 2, 10, 0.5)],
  },
  {
    id: 'speed', title: '속력과 거리', expression: '거리 = 속력 × 시간', output: { name: '거리', unit: 'm' }, constant: 1, goal: 14,
    inputs: [input('v', '속력', 'm/s', 1, 5, 20, 1), input('t', '시간', '초', 1, 10, 30, 1)],
  },
  {
    id: 'newton', title: '힘과 가속도', expression: '가속도 = 힘 ÷ 질량', output: { name: '가속도', unit: 'm/s²' }, constant: 1, goal: 2,
    inputs: [input('m', '질량', 'kg', -1, 5, 20, 1), input('f', '힘', 'N', 1, 20, 60, 5)],
  },
  {
    id: 'kinetic', title: '운동 에너지', expression: '운동 에너지 = ½ × 질량 × 속력²', output: { name: '운동 에너지', unit: 'J' }, constant: 0.5, goal: 7,
    inputs: [input('v', '속력', 'm/s', 2, 4, 12, 1), input('m', '질량', 'kg', 1, 2, 10, 1)],
  },
  {
    id: 'potential', title: '위치 에너지', expression: '위치 에너지 = 질량 × 9.8 × 높이', output: { name: '위치 에너지', unit: 'J' }, constant: 9.8, goal: 8,
    inputs: [input('h', '높이', 'm', 1, 3, 12, 1), input('m', '질량', 'kg', 1, 2, 10, 1)],
  },
  {
    id: 'density', title: '밀도', expression: '밀도 = 질량 ÷ 부피', output: { name: '밀도', unit: 'g/cm³' }, constant: 1, goal: 25,
    inputs: [input('v', '부피', 'cm³', -1, 50, 150, 5), input('m', '질량', 'g', 1, 100, 300, 10)],
  },
  {
    id: 'pressure', title: '압력', expression: '압력 = 힘 ÷ 넓이', output: { name: '압력', unit: 'N/m²' }, constant: 1, goal: 4,
    inputs: [input('a', '넓이', 'm²', -1, 2, 8, 0.5), input('f', '힘', 'N', 1, 40, 120, 10)],
  },
  {
    id: 'wave', title: '파동의 속력', expression: '파동의 속력 = 진동수 × 파장', output: { name: '파동의 속력', unit: 'm/s' }, constant: 1, goal: 13,
    inputs: [input('f', '진동수', 'Hz', 1, 5, 20, 1), input('l', '파장', 'm', 1, 2, 8, 0.5)],
  },
  {
    id: 'gas', title: '이상 기체', expression: '압력 = 몰수 × 8.31 × 온도 ÷ 부피', output: { name: '압력', unit: 'kPa' }, constant: 8.31, goal: 14,
    inputs: [input('v', '부피', 'L', -1, 20, 60, 1), input('t', '절대 온도', 'K', 1, 300, 700, 10), input('n', '몰수', 'mol', 1, 1, 4, 0.5)],
  },
  {
    id: 'heat', title: '열량', expression: '열량 = 비열 × 질량 × 온도 변화', output: { name: '열량', unit: 'J' }, constant: 1, goal: 35,
    inputs: [input('t', '온도 변화', '℃', 1, 10, 50, 1), input('m', '질량', 'g', 1, 100, 300, 10), input('c', '비열', 'J/(g·℃)', 1, 2.1, 5, 0.1)],
  },
  {
    id: 'molarity', title: '몰 농도', expression: '몰 농도 = 용질의 몰수 ÷ 용액의 부피', output: { name: '몰 농도', unit: 'mol/L' }, constant: 1, goal: 0.8,
    inputs: [input('v', '용액의 부피', 'L', -1, 2, 5, 0.1), input('n', '용질의 몰수', 'mol', 1, 1, 4, 0.5)],
  },
  {
    id: 'interest', title: '단리 이자', expression: '이자 = 원금 × 이율 × 기간', output: { name: '이자', unit: '만 원' }, constant: 0.01, goal: 7,
    inputs: [input('t', '기간', '년', 1, 3, 10, 1), input('r', '연이율', '%', 1, 4, 12, 0.5), input('p', '원금', '만 원', 1, 100, 500, 10)],
  },
  {
    id: 'revenue', title: '매출', expression: '매출 = 가격 × 판매량', output: { name: '매출', unit: '원' }, constant: 1, goal: 2500,
    inputs: [input('q', '판매량', '개', 1, 1000, 4000, 100), input('p', '가격', '원', 1, 3000, 10000, 500)],
  },
  {
    // MB to megabits: 8.
    id: 'transfer', title: '데이터 전송 시간', expression: '전송 시간 = 데이터 크기 × 8 ÷ 대역폭', output: { name: '전송 시간', unit: '초' }, constant: 8, goal: 160,
    inputs: [input('b', '대역폭', 'Mbps', -1, 100, 500, 10), input('s', '데이터 크기', 'MB', 1, 500, 2000, 50)],
  },
  {
    // Million instructions over GHz: thousandths of a second.
    id: 'cputime', title: 'CPU 실행 시간', expression: '실행 시간 = 명령어 수 × CPI ÷ 클럭 속도', output: { name: '실행 시간', unit: 'ms' }, constant: 1, goal: 4,
    inputs: [input('g', '클럭 속도', 'GHz', -1, 2, 5, 0.5), input('n', '명령어 수', '백만 개', 1, 10, 50, 1), input('c', 'CPI', '', 1, 2, 6, 0.5)],
  },
];

export const formulaById = (id: string) => FORMULAS.find(f => f.id === id) ?? null;
export const startValues = (formula: Formula): Values => Object.fromEntries(formula.inputs.map(i => [i.key, i.start]));
export const evaluate = (formula: Formula, values: Values) => formula.inputs.reduce((out, i) => out * values[i.key] ** i.power, formula.constant);

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
export const withUnit = (value: number, unit: string) => `${Number(value.toPrecision(4)).toLocaleString('ko-KR')}${unit ? ` ${unit}` : ''}`;

export const CHANGES = ['절반이 돼요', '두 배가 돼요', '네 배가 돼요'];
const changeFor = (power: number) => (power === -1 ? 0 : power);

interface FormulaMissionBase { id: string; title: string; task: string; concept: string; knob: string; start: Values }
export type FormulaMission =
  | (FormulaMissionBase & { kind: 'predict'; after: Values; answer: number; explain: string })
  | (FormulaMissionBase & { kind: 'adjust'; target: number });

const law = (formula: Formula, i: FormulaInput) =>
  `${josa(formula.output.name, '은/는')} ${i.name}${i.power === -1 ? '에 반비례한다' : i.power === 2 ? '의 제곱에 비례한다' : '에 비례한다'}. (${formula.expression})`;

/** One guess per input (what if it doubles?), then a value to reach with the first input. */
export function formulaMissions(formula: Formula): FormulaMission[] {
  const start = startValues(formula);
  const out = formula.output;
  const guesses = formula.inputs.map((i): FormulaMission => {
    const after = { ...start, [i.key]: i.start * 2 };
    return {
      id: `double-${i.key}`, kind: 'predict', knob: i.key, start, after, answer: changeFor(i.power),
      title: `${josa(i.name, '을/를')} 두 배로`,
      task: `나머지는 그대로 두고 ${josa(i.name, '을/를')} ${withUnit(i.start, i.unit)}에서 ${withUnit(i.start * 2, i.unit)}로 바꾸면 ${josa(out.name, '은/는')} 어떻게 될까요?`,
      explain: `${josa(out.name, '이/가')} ${withUnit(evaluate(formula, start), out.unit)}에서 ${withUnit(evaluate(formula, after), out.unit)}로 바뀌었어요.`,
      concept: law(formula, i),
    };
  });
  const knob = formula.inputs[0];
  const target = evaluate(formula, { ...start, [knob.key]: formula.goal });
  return [...guesses, {
    id: 'reach', kind: 'adjust', knob: knob.key, start, target,
    title: `${out.name} 맞추기`, task: `${josa(out.name, '을/를')} ${withUnit(target, out.unit)}에 맞추세요. ${knob.name}만 바꿀 수 있어요.`,
    concept: `${formula.expression}. ${josa(out.name, '을/를')} 정하면 필요한 ${josa(knob.name, '을/를')} 거꾸로 구할 수 있다.`,
  }];
}

export function judgeTarget(formula: Formula, values: Values, knobKey: string, target: number): { ok: boolean; message: string } {
  const value = evaluate(formula, values);
  const knob = formula.inputs.find(i => i.key === knobKey)!;
  const shown = withUnit(value, formula.output.unit);
  if (near(value, target)) return { ok: true, message: `${josa(knob.name, '이/가')} ${withUnit(values[knobKey], knob.unit)}일 때 ${josa(formula.output.name, '이/가')} ${shown}예요. ${formula.expression}` };
  const grow = (value < target) === knob.power > 0;
  return { ok: false, message: `${josa(formula.output.name, '이/가')} ${shown}라서 목표보다 ${value < target ? '작아요' : '커요'}. ${josa(knob.name, '을/를')} ${grow ? '키워' : '줄여'} 보세요.` };
}
