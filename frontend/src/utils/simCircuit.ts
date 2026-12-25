// The circuit simulation's physics and judging. No drawing here: a screen only shows what this says.

export interface Circuit {
  volts: number;
  ohms: number;
  /** A second resistor, and how it is joined to the first. */
  second: { ohms: number; join: 'series' | 'parallel' } | null;
}

export interface Reading {
  totalOhms: number;
  /** Current out of the battery, in amperes. */
  amps: number;
  /** Power used by the whole circuit, in watts. */
  watts: number;
}

export const VOLTS = { min: 0, max: 12, step: 0.5 };
export const OHMS = { min: 10, max: 1000, step: 10 };

export function measure({ volts, ohms, second }: Circuit): Reading {
  const totalOhms = !second ? ohms
    : second.join === 'series' ? ohms + second.ohms
    : (ohms * second.ohms) / (ohms + second.ohms);
  const amps = volts / totalOhms;
  return { totalOhms, amps, watts: volts * amps };
}

const trim = (n: number, digits: number) => String(Number(n.toFixed(digits)));
export const milliamps = (amps: number) => `${trim(amps * 1000, 1)} mA`;
export const wattText = (watts: number) => `${trim(watts, 3)} W`;
export const ohmText = (ohms: number) => `${trim(ohms, 1)} Ω`;

export interface Judgement { ok: boolean; message: string }

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** Mission: make exactly this current flow. */
export function judgeCurrent(circuit: Circuit, targetAmps: number): Judgement {
  const { amps } = measure(circuit);
  if (near(amps, targetAmps)) return { ok: true, message: `${milliamps(amps)}가 흘러요. 저항 = 전압 ÷ 전류 = ${circuit.volts} ÷ ${trim(targetAmps, 4)} = ${ohmText(circuit.volts / targetAmps)}이에요.` };
  return amps > targetAmps
    ? { ok: false, message: `${milliamps(amps)}가 흘러서 목표보다 커요. 저항을 키우면 전류가 줄어요.` }
    : { ok: false, message: `${milliamps(amps)}가 흘러서 목표보다 작아요. 저항을 줄이면 전류가 늘어요.` };
}

/** Mission: the smallest resistor (on the slider) that keeps the power within the limit. */
export function judgePower(circuit: Circuit, maxWatts: number): Judgement {
  const { watts } = measure(circuit);
  if (watts > maxWatts + 1e-9) return { ok: false, message: `${wattText(watts)}를 써서 한계를 넘었어요. 저항이 타 버릴 수 있어요. 저항을 키워 전류를 줄이세요.` };
  const smaller = measure({ ...circuit, ohms: circuit.ohms - OHMS.step });
  if (circuit.ohms > OHMS.min && smaller.watts <= maxWatts + 1e-9) return { ok: false, message: `${wattText(watts)}라서 안전하지만, 더 작은 저항도 버틸 수 있어요.` };
  return { ok: true, message: `딱 ${wattText(watts)}예요. 전압이 같으면 저항이 작을수록 전력을 더 많이 써요. (전력 = 전압 × 전류)` };
}
