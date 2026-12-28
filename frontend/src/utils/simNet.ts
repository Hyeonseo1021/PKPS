// A computer, a router and a far server with packets on the way between them. The sender follows TCP's own rules:
// open a connection, send a few, send more for every answer, slow down when one goes missing. Speeds, waits and stalls follow.
// Everything is slowed about a hundred times so that single packets can be seen.
import { dice, reach, say, type LabGoal, type LabInfo, type LabState } from './simLab.ts';

export type FlowKind = 'page' | 'file' | 'video';
export interface NetSetting {
  /** Packets a second the router can hand on. */
  rate: number;
  /** Seconds one way between router and server. */
  distance: number;
  /** Share of packets that vanish on the way. */
  loss: number;
  visitors: number;
}
export const START_NET: NetSetting = { rate: 12, distance: 0.8, loss: 0, visitors: 30 };
export const QUEUE = 14;
const LAST_HOP = 0.35, PAGE = 14, PLAY = 3, FIRST_BUFFER = 12, CAPACITY = 100;

type Step = 'hello' | 'answer' | 'ask' | 'data' | 'ack' | 'busy';
export interface Packet { id: number; flow: FlowKind; step: Step; n: number; leg: 'up' | 'down' | 'hop'; left: number; full: number; again: boolean; lostAt: number }
export interface Flow {
  kind: FlowKind; started: number; state: 'hello' | 'ask' | 'running';
  /** How many may be on the way at once, and where it stops doubling. */
  window: number; ease: number;
  next: number; top: number; acked: number; repeats: number; recover: number; timer: number; trip: number; sentAt: Record<number, number>;
  got: number[]; have: number;
  /** Video: seconds of play waiting, and whether it is showing. */
  played: number; playing: boolean; begun: boolean;
}
export interface NetState extends LabState {
  seed: number; nextId: number; flows: Partial<Record<FlowKind, Flow>>; packets: Packet[]; queue: Packet[]; serve: number;
  backlog: number; waiting: { flow: FlowKind; left: number }[];
  dropped: { at: number; where: 'way' | 'router'; x: number }[];
  page: { took: number } | 'error' | null;
  got: number; history: { rate: number; queue: number }[]; historyAt: number;
}

export const NET_GOALS: LabGoal[] = [
  { id: 'far', title: '회선이 가장 빠른데도 페이지를 늦게 열기', hint: '선이 굵어도 오가는 길이 멀면 어떻게 될까요?', learned: '웹 페이지는 연결하고, 요청하고, 조금씩 받느라 여러 번 오간다. 그래서 회선이 빨라도 멀면(지연이 크면) 늦게 열린다.' },
  { id: 'resend', title: '사라진 패킷을 다시 보내게 하기', hint: '패킷이 길에서 사라지게 해 보세요.', learned: 'TCP는 확인 응답이 오지 않은 패킷을 다시 보내고, 한 번에 보내는 양을 줄인다. 그래서 조금만 잃어도 크게 느려진다.' },
  { id: 'overflow', title: '공유기의 줄을 넘치게 하기', hint: '들어오는 것이 나가는 것보다 많아야 해요. 큰 파일을 받아 보세요.', learned: '공유기는 다 내보내지 못한 패킷을 줄 세우고, 줄이 차면 버린다. 버려진 것을 보고 보내는 쪽이 속도를 늦춘다(혼잡 제어).' },
  { id: 'stall', title: '파일을 받느라 영상이 멈추게 하기', hint: '좁은 회선을 둘이 나눠 쓰면 어떻게 될까요?', learned: '같은 회선을 쓰면 대역폭을 나눠 갖는다. 영상이 쓰는 만큼을 받지 못하면 모아 둔 것이 떨어져 멈춘다(버퍼링).' },
  { id: 'crowd', title: '접속자를 몰리게 해 서버를 마비시키기', hint: '서버가 한 번에 맞을 수 있는 손님에는 끝이 있어요.', learned: '요청이 처리할 수 있는 양을 넘으면 줄이 끝없이 길어지고, 회선이 멀쩡해도 오류가 난다. 그래서 서버를 여러 대로 나눈다.' },
];
export const NET_SIM: LabInfo = { id: 'network', title: '네트워크', subject: '컴퓨터', goal: '웹 페이지를 열고, 파일을 받고, 영상을 보면서 오가는 패킷을 지켜보세요. 길이 멀거나 좁거나 패킷이 사라지면 무엇이 달라질까요?' };
export const FLOWS: Record<FlowKind, string> = { page: '웹 페이지', file: '큰 파일', video: '영상' };

export const newNetState = (): NetState => ({ time: 0, log: [], reached: [], seed: 3, nextId: 1, flows: {}, packets: [], queue: [], serve: 0, backlog: 0, waiting: [], dropped: [], page: null, got: 0, history: [], historyAt: 0 });

const clone = (s: NetState): NetState => ({
  ...s, packets: s.packets.map(p => ({ ...p })), queue: [...s.queue], waiting: s.waiting.map(w => ({ ...w })),
  flows: Object.fromEntries(Object.entries(s.flows).map(([k, f]) => [k, { ...f, sentAt: { ...f.sentAt }, got: [...f.got] }])),
});

function put(s: NetState, set: NetSetting, flow: FlowKind, step: Step, n = 0, again = false) {
  const up = step === 'hello' || step === 'ask' || step === 'ack', full = up ? set.distance + LAST_HOP : set.distance;
  const rand = dice(s);
  // Only what the server sends goes missing here; answers are small and get through.
  const lostAt = step === 'data' && rand() < set.loss ? 0.2 + 0.6 * rand() : 2;
  s.packets.push({ id: s.nextId++, flow, step, n, leg: up ? 'up' : 'down', left: full, full, again, lostAt });
}

const begin = (kind: FlowKind, time: number): Flow => ({ kind, started: time, state: 'hello', window: 2, ease: 32, next: 0, top: 0, acked: 0, repeats: 0, recover: 0, timer: 0, trip: 0, sentAt: {}, got: [], have: 0, played: 0, playing: false, begun: false });

export function startFlow(before: NetState, set: NetSetting, kind: FlowKind): NetState {
  const s = clone(before);
  stop(s, kind);
  s.flows[kind] = begin(kind, s.time);
  if (kind === 'page') s.page = null;
  put(s, set, kind, 'hello');
  return s;
}
function stop(s: NetState, kind: FlowKind) {
  delete s.flows[kind];
  s.packets = s.packets.filter(p => p.flow !== kind); s.queue = s.queue.filter(p => p.flow !== kind); s.waiting = s.waiting.filter(w => w.flow !== kind);
}
export function stopFlow(before: NetState, kind: FlowKind): NetState { const s = clone(before); stop(s, kind); return s; }

/** The server sends as much as the window and what there is to send allow. */
function send(s: NetState, set: NetSetting, f: Flow) {
  const end = f.kind === 'page' ? PAGE : f.kind === 'video' ? Math.floor(f.played * PLAY) + 30 : Infinity;
  while (f.next < end && f.next - f.acked < Math.floor(f.window)) {
    const again = f.next < f.top;
    if (!(again && f.got.includes(f.next))) put(s, set, f.kind, 'data', f.next, again);
    if (!again) f.sentAt[f.next] = s.time;
    f.next++; f.top = Math.max(f.top, f.next); f.timer = 0;
  }
}
function resend(s: NetState, set: NetSetting, f: Flow) {
  // The answers also tell which later ones did arrive, so every gap is filled at once.
  const last = Math.max(f.acked, ...f.got);
  for (let n = f.acked, sent = 0; n <= last && sent < Math.max(1, f.window); n++) if (!f.got.includes(n)) { put(s, set, f.kind, 'data', n, true); delete f.sentAt[n]; sent++; }
  f.timer = 0;
  tellAgain(s);
}
function tellAgain(s: NetState) {
  if (!s.log.some(l => l.id === 'resend' && s.time - l.at < 8)) say(s, 'resend', '확인 응답이 오지 않아 서버가 같은 패킷을 다시 보내고, 보내는 양을 줄였어요.');
}

function arrive(s: NetState, set: NetSetting, p: Packet) {
  const f = s.flows[p.flow];
  if (!f) return;
  switch (p.step) {
    case 'hello': put(s, set, p.flow, 'answer'); break;
    case 'answer': f.state = 'ask'; put(s, set, p.flow, 'ask'); break;
    case 'ask':
      if (s.backlog >= 30) put(s, set, p.flow, 'busy');
      else s.waiting.push({ flow: p.flow, left: 0.1 + s.backlog / 12 });
      break;
    case 'busy':
      say(s, 'crowd', `${FLOWS[p.flow]} 요청이 거절됐어요. 서버가 밀려든 접속을 감당하지 못해요.`); reach(s, 'crowd');
      if (p.flow === 'page') s.page = 'error';
      stop(s, p.flow); break;
    case 'data': {
      s.got++;
      if (p.n >= f.have && !f.got.includes(p.n)) f.got.push(p.n);
      while (f.got.includes(f.have)) { f.got.splice(f.got.indexOf(f.have), 1); f.have++; }
      put(s, set, p.flow, 'ack', f.have);
      if (p.again && set.loss > 0) reach(s, 'resend');
      if (f.kind === 'page' && f.have >= PAGE) {
        const took = s.time - f.started;
        s.page = { took }; say(s, 'page', `웹 페이지가 ${took.toFixed(1)}초 만에 열렸어요. 그동안 ${Math.max(1, Math.round(took / (2 * (set.distance + LAST_HOP))))}번쯤 오갔어요.`);
        if (set.rate >= 28 && set.loss === 0 && took > 11) reach(s, 'far');
        stop(s, 'page');
      }
      break;
    }
    case 'ack':
      if (p.n > f.acked) {
        const sent = f.sentAt[p.n - 1];
        if (sent !== undefined) f.trip = f.trip ? f.trip * 0.8 + (s.time - sent) * 0.2 : s.time - sent;
        const many = p.n - f.acked;
        for (let i = f.acked; i < p.n; i++) delete f.sentAt[i];
        f.acked = p.n; f.next = Math.max(f.next, f.acked); f.repeats = 0; f.timer = 0;
        if (f.acked >= f.recover) f.window = Math.min(48, f.window + (f.window < f.ease ? many : many / f.window));
      } else if (++f.repeats === 3 && f.acked >= f.recover) { f.ease = Math.max(2, f.window / 2); f.window = f.ease; f.recover = f.next; resend(s, set, f); }
      send(s, set, f);
      break;
  }
}

function step(s: NetState, set: NetSetting, dt: number) {
  s.time += dt;
  // Other people's requests fill the server's line, and it works them off.
  s.backlog = Math.min(40, Math.max(0, s.backlog + ((set.visitors - CAPACITY) / 12) * dt));
  if (set.visitors < CAPACITY) s.backlog = Math.max(s.backlog, (set.visitors / CAPACITY) ** 4 * 4);
  for (const w of [...s.waiting]) {
    w.left -= dt;
    const f = s.flows[w.flow];
    if (w.left <= 0) { s.waiting = s.waiting.filter(o => o !== w); if (f) { f.state = 'running'; send(s, set, f); } }
  }

  for (const p of [...s.packets]) {
    p.left -= dt;
    if (p.leg === 'down' && 1 - p.left / p.full > p.lostAt) { s.packets.splice(s.packets.indexOf(p), 1); s.dropped = [...s.dropped, { at: s.time, where: 'way', x: p.lostAt }]; continue; }
    if (p.left > 0) continue;
    const at = s.packets.indexOf(p);
    if (at < 0) continue;
    s.packets.splice(at, 1);
    if (p.leg === 'down') {
      if (s.queue.length < QUEUE) s.queue.push(p);
      else {
        s.dropped = [...s.dropped, { at: s.time, where: 'router', x: 1 }];
        if (!s.log.some(l => l.id === 'overflow' && s.time - l.at < 10)) say(s, 'overflow', '공유기의 줄이 꽉 차서 새로 온 패킷을 버렸어요.');
        reach(s, 'overflow');
        // A lost hello or answer would leave it hanging, so those are let through.
        if (p.step !== 'data') s.queue.push(p);
      }
    } else arrive(s, set, p);
  }
  if (s.queue.length) {
    s.serve += set.rate * dt;
    while (s.serve >= 1 && s.queue.length) { s.serve -= 1; const p = s.queue.shift()!; s.packets.push({ ...p, leg: 'hop', left: LAST_HOP, full: LAST_HOP, lostAt: 2 }); }
  } else s.serve = 0;

  for (const f of Object.values(s.flows)) {
    if (f.state !== 'running') continue;
    f.timer += dt;
    // Nothing heard for a long while: start again from one.
    if (f.next > f.acked && f.timer > 1 + 2 * Math.max(f.trip, 2 * (set.distance + LAST_HOP))) { f.ease = Math.max(2, f.window / 2); f.window = 1; f.next = f.acked; f.recover = 0; f.repeats = 0; f.sentAt = {}; f.timer = 0; tellAgain(s); send(s, set, f); }
    if (f.kind !== 'video') continue;
    const waiting = f.have - f.played * PLAY;
    if (f.playing) {
      f.played += dt;
      if (waiting <= 0) { f.playing = false; say(s, 'stall', '모아 둔 영상이 떨어져 재생이 멈췄어요.'); if (s.flows.file) reach(s, 'stall'); }
    } else if (waiting >= FIRST_BUFFER) { f.playing = true; f.begun = true; }
    send(s, set, f);
  }
}

export function runNet(before: NetState, set: NetSetting, seconds: number): NetState {
  const s = clone(before);
  for (let i = Math.max(1, Math.round(seconds * 60)); i > 0; i--) step(s, set, 1 / 60);
  s.dropped = s.dropped.filter(d => s.time - d.at < 0.8);
  if (s.time - s.historyAt >= 0.5) { s.history = [...s.history.slice(-119), { rate: s.got / (s.time - s.historyAt), queue: s.queue.length }]; s.got = 0; s.historyAt = s.time; }
  return s;
}

export function netNews(s: NetState): string {
  const { page, file, video } = s.flows;
  if (page?.state === 'hello') return '먼저 서버와 연결을 맺고 있어요. 인사가 한 번 오가야 해요.';
  if (page?.state === 'ask') return s.waiting.length ? '서버가 앞선 요청부터 처리하고 있어요.' : '연결이 됐어요. 이제 페이지를 달라고 요청하고 있어요.';
  if (video?.begun && !video.playing) return '영상이 멈췄어요. 이어서 볼 만큼 다시 모으는 중이에요.';
  if (page) return '페이지를 조각조각 나누어 받고 있어요.';
  if (file) return s.queue.length > QUEUE / 2 ? '보내는 양이 회선보다 많아 공유기에 줄이 늘어서고 있어요.' : '확인 응답이 올 때마다 서버가 한 번에 더 많이 보내고 있어요.';
  if (video) return video.playing ? '보는 만큼보다 조금 앞서서 받아 두고 있어요.' : '영상을 틀기 전에 조금 모으고 있어요.';
  return s.page === 'error' ? '페이지를 열지 못했어요. 접속자를 줄이고 다시 해 보세요.' : '';
}
