// A PC that runs: heat, power, clocks and memory act on each other a tick at a time.
// Nothing here is scripted. Overheating, slowing down and cutting out come out of the rules below,
// which are simplified but use the sizes real desktop parts have.

import { memoryNeeded, newOsState, osTick, type AppId, type OsState, type PagePolicy } from './simOs.ts';

export type { AppId } from './simOs.ts';
export type CpuId = 'c6' | 'c8' | 'c16';
export type GpuId = 'none' | 'g120' | 'g220' | 'g350';
export type CoolerId = 'stock' | 'tower' | 'liquid';
export type DiskId = 'hdd' | 'sata' | 'nvme';

interface Part { name: string; note: string }
/** watts: at full load and full clock. fps: what the CPU alone could prepare per second in the game. */
export const CPUS: Record<CpuId, Part & { cores: number; watts: number; fps: number }> = {
  c6: { name: '6코어 CPU', note: '65 W', cores: 6, watts: 65, fps: 150 },
  c8: { name: '8코어 CPU', note: '120 W', cores: 8, watts: 120, fps: 190 },
  c16: { name: '16코어 CPU', note: '170 W', cores: 16, watts: 170, fps: 200 },
};
/** fps: what the card alone could draw per second at FHD. `none` is the graphics built into the CPU. */
export const GPUS: Record<GpuId, Part & { watts: number; fps: number }> = {
  none: { name: '내장 그래픽', note: '카드 없음', watts: 0, fps: 22 },
  g120: { name: '보급형 그래픽카드', note: '120 W', watts: 120, fps: 95 },
  g220: { name: '중급 그래픽카드', note: '220 W', watts: 220, fps: 170 },
  g350: { name: '고급 그래픽카드', note: '350 W', watts: 350, fps: 260 },
};
/** degrees: how much hotter than the case air each watt makes the CPU, with the fan at full speed. */
export const COOLERS: Record<CoolerId, Part & { degrees: number }> = {
  stock: { name: '기본 쿨러', note: '작은 방열판', degrees: 0.42 },
  tower: { name: '타워형 공랭', note: '큰 방열판', degrees: 0.24 },
  liquid: { name: '수랭 쿨러', note: '라디에이터', degrees: 0.17 },
};
/** boot: seconds to start. page: seconds to bring in one page, slowed down as everything in simOs.ts is. */
export const DISKS: Record<DiskId, Part & { boot: number; page: number }> = {
  hdd: { name: 'HDD', note: '하드디스크', boot: 12, page: 0.8 },
  sata: { name: 'SATA SSD', note: '케이블 연결', boot: 6, page: 0.25 },
  nvme: { name: 'NVMe SSD', note: 'M.2 슬롯', boot: 4, page: 0.1 },
};
export const MEMORY: Record<'r8' | 'r16' | 'r32', Part & { gb: number; sticks: 1 | 2 }> = {
  r8: { name: '8 GB', note: '한 개', gb: 8, sticks: 1 },
  r16: { name: '16 GB', note: '8 GB 두 개', gb: 16, sticks: 2 },
  r32: { name: '32 GB', note: '16 GB 두 개', gb: 32, sticks: 2 },
};
export const PSUS: Record<'p450' | 'p650' | 'p850', Part & { watts: number }> = {
  p450: { name: '450 W', note: '파워', watts: 450 },
  p650: { name: '650 W', note: '파워', watts: 650 },
  p850: { name: '850 W', note: '파워', watts: 850 },
};
export const APPS: Record<AppId, { name: string; note: string; gb: number }> = {
  game: { name: '3D 게임', note: '그래픽카드를 많이 써요', gb: 10 },
  render: { name: '영상 변환', note: 'CPU 코어를 모두 써요', gb: 6 },
  browser: { name: '브라우저 탭 40개', note: '메모리를 많이 써요', gb: 5 },
};

export interface Rig {
  cpu: CpuId; gpu: GpuId; cooler: CoolerId; paste: boolean; memory: keyof typeof MEMORY; disk: DiskId; psu: keyof typeof PSUS; caseFans: 0 | 1 | 2 | 3;
  /** Parts taken out of the case. The graphics card has its own `none`. */
  out: Removable[];
  /** Both memory sticks in slots of one channel (A1 and A2) instead of one in each. */
  sameChannel: boolean;
}
export type Removable = 'cpu' | 'cooler' | 'memory' | 'disk' | 'psu';
/** Parts that can be tried but don't go in. */
export const MISFITS: Partial<Record<Removable, { name: string; note: string; text: string }>> = {
  cpu: { name: 'LGA1700 CPU', note: '다른 소켓', text: 'LGA1700 CPU는 들어가지 않아요. 이 메인보드의 소켓은 AM5라 접점의 배열이 달라요.' },
  memory: { name: 'DDR4 메모리', note: '다른 세대', text: 'DDR4 메모리는 들어가지 않아요. 홈의 위치가 이 메인보드의 DDR5 슬롯과 달라요.' },
};
/** What can be changed while it runs. */
export interface Controls { fan: number; room: number; fourK: boolean; cpuFanStuck: boolean; apps: AppId[]; pagePolicy: PagePolicy; gameFirst: boolean }

export type Power = 'off' | 'booting' | 'on';
export type Halt = 'heat' | 'power' | null;
export type EventId = 'boot' | 'no-power' | 'no-boot' | 'misfit' | 'cpu-throttle' | 'cpu-recover' | 'gpu-throttle' | 'swap' | 'halt-heat' | 'halt-power' | 'render-done';
export interface LogLine { at: number; id: EventId; text: string }
export type GoalId = 'noboot' | 'smooth' | 'both' | 'throttle' | 'heat' | 'overload' | 'swap' | 'queue';

export interface RigState {
  time: number;
  power: Power;
  halt: Halt;
  booted: number;
  /** The missing part that keeps it from starting. */
  fault: 'cpu' | 'memory' | 'disk' | null;
  cpuTemp: number; gpuTemp: number; caseTemp: number;
  /** Share of full speed each chip runs at; below 1 it is slowing itself down to cool off. */
  cpuClock: number; gpuClock: number;
  cpuLoad: number; gpuLoad: number;
  cpuWatts: number; gpuWatts: number; watts: number;
  /** The highest draw of a moment: a graphics card jumps well above its average. */
  peak: number;
  overloadFor: number;
  memoryGb: number;
  /** Share of the time programs run instead of waiting for a page from the disk. */
  memorySpeed: number;
  os: OsState;
  fps: number;
  limit: 'cpu' | 'queue' | 'gpu' | 'memory' | null;
  render: number;
  history: { at: number; cpu: number; gpu: number }[];
  log: LogLine[];
  held: Partial<Record<GoalId, number>>;
  reached: GoalId[];
}

export const CPU_LIMIT = 95;
export const GPU_LIMIT = 85;
const CPU_CUTOFF = 105;
/** A power supply bears a little more than its label before its protection cuts it off. */
export const PSU_MARGIN = 1.1;
const GPU_SPIKE = 1.5;
const BOARD_WATTS = 45;
const HISTORY_SECONDS = 90;
export const RENDER_WORK = 100;

/** The things to bring about, by whatever setup does it. `hold` is for how many seconds. */
export const GOALS: { id: GoalId; title: string; hint: string; hold: number; learned: string }[] = [
  { id: 'noboot', title: '켜지지 않는 PC 만들기', hint: '전원은 들어오지만 켜지지 않아야 해요. 전원을 끄고 부품을 하나씩 빼 보세요.', hold: 0,
    learned: 'CPU나 메모리가 없으면 팬만 돌고 화면이 나오지 않는다. 저장 장치가 없으면 화면은 나오지만 읽어 올 운영체제가 없다. 증상으로 원인을 좁힐 수 있다.' },
  { id: 'smooth', title: '4K 게임을 60 fps 이상으로 20초', hint: '모니터 아래에 무엇이 속도를 막고 있는지 나와요.', hold: 20,
    learned: '화면 속도는 CPU와 그래픽카드 가운데 느린 쪽이 정한다. 느린 쪽을 바꿔야 빨라진다.' },
  { id: 'both', title: '영상 변환 중에 게임 120 fps를 CPU 80°C 아래로 30초', hint: '코어, 메모리, 그래픽카드, 쿨러 가운데 하나만 모자라도 안 돼요. 코어를 누구에게 먼저 줄지도 정할 수 있어요.', hold: 30,
    learned: 'CPU 온도는 쓰는 전력, 쿨러의 성능, 케이스 안 공기의 온도로 정해진다. 케이스에 바람이 통해야 쿨러도 제 몫을 한다.' },
  { id: 'throttle', title: 'CPU가 스스로 느려지게 만들기', hint: 'CPU를 오래, 힘껏 쓰게 해 보세요.', hold: 0,
    learned: 'CPU는 한계 온도(여기서는 95°C)에 닿으면 클럭을 낮춰 열을 줄인다. 그만큼 느려진다.' },
  { id: 'heat', title: '과열로 꺼뜨리기', hint: '느려지는 것만으로는 식지 않을 만큼 방열을 나쁘게 해 보세요.', hold: 0,
    learned: '클럭을 낮춰도 열을 내보내지 못하면 CPU는 망가지기 전에 전원을 끊는다.' },
  { id: 'overload', title: '전력 부족으로 꺼뜨리기', hint: '부품이 순간적으로 쓰는 전력이 파워의 용량을 넘어야 해요.', hold: 0,
    learned: '그래픽카드는 순간적으로 평소보다 훨씬 많은 전력을 쓴다. 그래서 파워는 평균보다 넉넉해야 한다.' },
  { id: 'swap', title: '메모리에서 페이지 밀어내기', hint: '프로그램마다 쓰는 메모리가 있어요. 운영체제 안에서 보여요.', hold: 0,
    learned: '메모리가 꽉 차면 운영체제는 어떤 페이지를 저장 장치로 밀어내고 새 페이지를 들인다. 밀려난 페이지를 다시 쓰려면 저장 장치에서 읽어 올 때까지 기다려야 해서 느려진다(페이지 폴트).' },
  { id: 'queue', title: '스레드가 코어를 기다리게 만들기', hint: '코어 수보다 할 일이 많아야 해요. 운영체제 안에서 보여요.', hold: 0,
    learned: '스레드가 코어보다 많으면 운영체제가 짧은 시간씩 번갈아 코어를 준다. 급한 프로그램에 먼저 주면 그 프로그램은 빨라지고 나머지는 느려진다.' },
];

export const START_RIG: Rig = { cpu: 'c6', gpu: 'g120', cooler: 'stock', paste: true, memory: 'r16', disk: 'nvme', psu: 'p650', caseFans: 1, out: [], sameChannel: false };
export const START_CONTROLS: Controls = { fan: 60, room: 24, fourK: false, cpuFanStuck: false, apps: [], pagePolicy: 'lru', gameFirst: false };

export const newRigState = (room = START_CONTROLS.room): RigState => ({
  time: 0, power: 'off', halt: null, booted: 0, fault: null, cpuTemp: room, gpuTemp: room, caseTemp: room, cpuClock: 1, gpuClock: 1, cpuLoad: 0, gpuLoad: 0,
  cpuWatts: 0, gpuWatts: 0, watts: 0, peak: 0, overloadFor: 0, memoryGb: 0, memorySpeed: 1, os: newOsState(MEMORY[START_RIG.memory].gb), fps: 0, limit: null, render: 0, history: [], log: [], held: {}, reached: [],
});

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Degrees above the case air for each watt the CPU turns into heat. */
export function cpuResistance(rig: Rig, controls: Controls): number {
  if (rig.out.includes('cooler')) return 8;
  const air = controls.cpuFanStuck ? 0.15 : 0.45 + 0.55 * (controls.fan / 100);
  return COOLERS[rig.cooler].degrees / air + (rig.paste ? 0 : 0.35);
}

/** What the programs get done right now. How long they wait for a core or a page comes from inside, `os`. */
export function workload(rig: Rig, controls: Controls, cpuClock: number, gpuClock: number, os: OsState) {
  const cpu = CPUS[rig.cpu];
  const running = (app: AppId) => controls.apps.includes(app);
  const memoryGb = memoryNeeded(controls.apps);
  const memorySpeed = Math.min(1, ...controls.apps.map(app => os.flow[app]));

  let fps = 0, gpuLoad = 0, gameCpu = 0;
  let limit: RigState['limit'] = null;
  if (running('game')) {
    // Its five threads each want a core. Memory on one channel gives half the bandwidth.
    const share = os.flow.game > 0.05 ? Math.min(1, os.cores.game / (5 * os.flow.game)) : 1;
    const cpuFps = cpu.fps * cpuClock * (MEMORY[rig.memory].sticks === 1 || rig.sameChannel ? 0.8 : 1) * Math.max(0.05, share);
    const gpuFps = GPUS[rig.gpu].fps * gpuClock * (controls.fourK ? 0.3 : 1);
    fps = Math.min(cpuFps, gpuFps) * os.flow.game;
    gpuLoad = fps / gpuFps;
    gameCpu = Math.min(1, 5 / cpu.cores) * (fps / cpuFps);
    limit = os.flow.game < 0.9 ? 'memory' : cpuFps < gpuFps ? (share < 0.9 ? 'queue' : 'cpu') : 'gpu';
  }
  const busy = Object.values(os.cores).reduce((a, b) => a + b, 0) / cpu.cores;
  const cpuLoad = clamp(running('render') ? busy : 0.03 + gameCpu + (running('browser') ? 0.08 : 0), 0, 1);
  /** Work done each second; a six-core at full clock finishes in about a minute and a half. */
  const renderRate = running('render') ? (os.cores.render * cpuClock) / 5.4 : 0;
  return { fps, cpuLoad, gpuLoad, memoryGb, memorySpeed, limit, renderRate };
}

/** Power a chip draws: some always, the rest with its load and steeply with its clock. */
const chipWatts = (full: number, load: number, clock: number) => full * (0.12 + 0.88 * load * clock ** 2.5);

const say = (state: RigState, id: EventId, text: string): RigState => ({ ...state, log: [{ at: state.time, id, text }, ...state.log].slice(0, 30) });

function halt(state: RigState, why: 'heat' | 'power'): RigState {
  const text = why === 'heat'
    ? `CPU가 ${Math.round(state.cpuTemp)}°C까지 올라 망가지기 전에 전원을 끊었어요.`
    : `순간 전력 ${Math.round(state.peak)} W를 파워가 버티지 못해 전원이 끊겼어요.`;
  const next = say({ ...state, power: 'off', halt: why, booted: 0 }, why === 'heat' ? 'halt-heat' : 'halt-power', text);
  return reach(next, why === 'heat' ? 'heat' : 'overload');
}

const reach = (state: RigState, id: GoalId): RigState => (state.reached.includes(id) ? state : { ...state, reached: [...state.reached, id] });

export function pressPower(state: RigState): RigState {
  return state.power === 'off' ? { ...state, power: 'booting', halt: null, booted: 0, overloadFor: 0, render: 0 } : { ...state, power: 'off', halt: null, booted: 0 };
}

const NO_BOOT = {
  cpu: '팬은 도는데 화면이 나오지 않아요. 명령을 실행할 CPU가 없어요.',
  memory: '팬은 도는데 화면이 나오지 않아요. CPU가 일을 펼쳐 둘 메모리가 없어요.',
  disk: '화면은 나오지만 부팅할 장치를 찾지 못했어요. 운영체제가 저장 장치에 들어 있어요.',
};

/** Trying a part that is not made for this board. */
export const tryMisfit = (state: RigState, part: Removable): RigState => (MISFITS[part] ? say(state, 'misfit', MISFITS[part].text) : state);

function tick(before: RigState, rig: Rig, controls: Controls, dt: number): RigState {
  let s: RigState = { ...before, time: before.time + dt };
  const live = s.power !== 'off';
  if (s.power === 'booting') {
    if (rig.out.includes('psu')) return record(say({ ...s, power: 'off' }, 'no-power', '전원 버튼을 눌러도 아무 일도 없어요. 전기를 나눠 줄 파워가 없어요.'));
    s.fault = (['cpu', 'memory', 'disk'] as const).find(part => rig.out.includes(part)) ?? null;
    if (s.fault && s.booted === 0) s = reach(say(s, 'no-boot', NO_BOOT[s.fault]), 'noboot');
    s.booted += dt;
    if (!s.fault && s.booted >= DISKS[rig.disk].boot) s = say({ ...s, power: 'on' }, 'boot', `${DISKS[rig.disk].name}에서 운영체제를 읽어 ${DISKS[rig.disk].boot}초 만에 켜졌어요.`);
  }

  const gb = MEMORY[rig.memory].gb;
  s.os = s.power === 'on'
    ? osTick(before.power === 'on' ? before.os : newOsState(gb), { cores: CPUS[rig.cpu].cores, gb, loadSeconds: DISKS[rig.disk].page, apps: controls.apps, policy: controls.pagePolicy, gameFirst: controls.gameFirst }, dt)
    : before.power === 'on' || before.os.frames.length !== gb ? newOsState(gb) : before.os;

  const idle = { fps: 0, cpuLoad: s.power !== 'booting' ? 0 : s.fault ? 0.05 : 0.4, gpuLoad: 0, memoryGb: live && !s.fault ? 3 : 0, memorySpeed: 1, limit: null, renderRate: 0 };
  const work = s.power === 'on' ? workload(rig, controls, s.cpuClock, s.gpuClock, s.os) : idle;
  const cpu = CPUS[rig.cpu], gpu = GPUS[rig.gpu];
  const cpuWatts = live && !rig.out.includes('cpu') ? chipWatts(cpu.watts, work.cpuLoad, s.cpuClock) : 0;
  const gpuWatts = live ? chipWatts(gpu.watts, work.gpuLoad, s.gpuClock) : 0;
  const board = live ? BOARD_WATTS + rig.caseFans * 3 : 0;
  s = {
    ...s, fps: work.fps, cpuLoad: work.cpuLoad, gpuLoad: work.gpuLoad, memoryGb: work.memoryGb, limit: work.limit,
    cpuWatts, gpuWatts, watts: cpuWatts + gpuWatts + board, peak: cpuWatts + gpuWatts * GPU_SPIKE + board, memorySpeed: work.memorySpeed,
  };

  // Heat: each part warms with what it burns and cools towards the air around it.
  const air = live ? controls.fan / 100 : 0;
  const cpuLoss = 1 / cpuResistance(rig, live ? controls : { ...controls, fan: 0 });
  const gpuLoss = gpu.watts ? (gpu.watts / 38) * (live ? 1 : 0.4) : 5;
  s.cpuTemp += ((cpuWatts - (before.cpuTemp - before.caseTemp) * cpuLoss) / (rig.out.includes('cooler') ? 12 : 55)) * dt;
  s.gpuTemp += ((gpuWatts - (before.gpuTemp - before.caseTemp) * gpuLoss) / 90) * dt;
  s.caseTemp += ((s.watts - (before.caseTemp - controls.room) * (12 + 14 * rig.caseFans * air)) / 330) * dt;

  if (!live) return record({ ...s, cpuClock: 1, gpuClock: 1 });

  // A hot chip slows itself down, and speeds up again once it has cooled.
  const clocked = (clock: number, temp: number, limit: number) => clamp(clock + (temp > limit ? -0.12 * (temp - limit) : temp < limit - 3 ? 0.12 : 0) * dt, 0.35, 1);
  s.cpuClock = clocked(s.cpuClock, s.cpuTemp, CPU_LIMIT);
  s.gpuClock = clocked(s.gpuClock, s.gpuTemp, GPU_LIMIT);
  const last = (...ids: EventId[]) => s.log.find(line => ids.includes(line.id))?.id;
  if (s.cpuClock < 0.95 && last('cpu-throttle', 'cpu-recover', 'boot', 'halt-heat', 'halt-power') !== 'cpu-throttle') s = reach(say(s, 'cpu-throttle', `CPU가 ${CPU_LIMIT}°C에 닿아 스스로 속도를 낮추기 시작했어요.`), 'throttle');
  else if (s.cpuClock === 1 && last('cpu-throttle', 'cpu-recover', 'boot', 'halt-heat', 'halt-power') === 'cpu-throttle') s = say(s, 'cpu-recover', 'CPU가 식어서 원래 속도로 돌아왔어요.');
  if (s.gpuClock < 0.95 && before.gpuClock >= 0.95) s = say(s, 'gpu-throttle', `그래픽카드가 ${GPU_LIMIT}°C에 닿아 속도를 낮췄어요.`);
  if (s.os.evictions > 0 && before.os.evictions === 0) s = reach(say(s, 'swap', `메모리가 ${work.memoryGb - gb} GB 모자라 쓰던 페이지를 ${DISKS[rig.disk].name}로 밀어내기 시작했어요.`), 'swap');
  if (s.os.threads.filter(t => t.awake && t.core === null).length >= 3) s = reach(s, 'queue');

  if (work.renderRate > 0 && s.render < RENDER_WORK) {
    s.render = Math.min(RENDER_WORK, s.render + work.renderRate * dt);
    if (s.render === RENDER_WORK) s = say(s, 'render-done', '영상 하나를 모두 변환하고 다음 영상을 시작했어요.');
  } else s.render = 0;

  const rated = PSUS[rig.psu].watts * PSU_MARGIN;
  s.overloadFor = s.peak > rated ? s.overloadFor + dt : 0;
  if (s.overloadFor > 0.4) return record(halt(s, 'power'));
  if (s.cpuTemp >= CPU_CUTOFF) return record(halt(s, 'heat'));

  const holding: Partial<Record<GoalId, boolean>> = {
    smooth: controls.fourK && s.fps >= 60,
    both: s.fps >= 120 && work.renderRate > 0 && s.cpuTemp < 80,
  };
  s.held = { ...s.held };
  for (const goal of GOALS) {
    if (!goal.hold) continue;
    s.held[goal.id] = holding[goal.id] ? (s.held[goal.id] ?? 0) + dt : 0;
    if (s.held[goal.id]! >= goal.hold) s = reach(s, goal.id);
  }
  return record(s);
}

/** A point a second for the graph. */
function record(s: RigState): RigState {
  const last = s.history[s.history.length - 1];
  if (last && s.time - last.at < 1) return s;
  return { ...s, history: [...s.history.filter(p => s.time - p.at <= HISTORY_SECONDS), { at: s.time, cpu: s.cpuTemp, gpu: s.gpuTemp }] };
}

/** The same machine `seconds` later. Small ticks keep the result the same at any playback speed. */
export function run(state: RigState, rig: Rig, controls: Controls, seconds: number): RigState {
  const ticks = Math.max(1, Math.round(seconds / 0.1));
  // Rounded, or the last digits of the division would tip what happens inside.
  const dt = Math.round((seconds / ticks) * 1e6) / 1e6;
  let s = state;
  for (let i = 0; i < ticks; i++) s = tick(s, rig, controls, dt);
  return s;
}

export const RIG_SIM = { id: 'pc-run', title: '컴퓨터', subject: '하드웨어와 운영체제', goal: 'PC를 조립하고 켜서 마음껏 써 보세요. 켜진 PC 안으로 들어가면 프로그램이 코어와 메모리를 나눠 쓰는 모습이 보여요. 열, 전력, 메모리가 서로 얽혀 움직이고, 무리하면 느려지거나 꺼져요.' };
