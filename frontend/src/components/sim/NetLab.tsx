import { useCallback, useReducer, useState } from 'react';
import { carry, fresh } from '../../utils/simLab';
import { FLOWS, NET_GOALS, NET_SIM, netNews, newNetState, QUEUE, runNet, START_NET, startFlow, stopFlow, type FlowKind, type NetSetting, type NetState, type Packet } from '../../utils/simNet';
import { Knob } from './Knob';
import { toggle } from './lab';
import { LabFrame, type LabScope } from './LabFrame';
import { Scene } from './Scene';
import { Strip } from './Strip';
import { useTicks } from './useTicks';

interface World { state: NetState; setting: NetSetting }
type Action = { type: 'tick'; seconds: number } | { type: 'flow'; kind: FlowKind } | { type: 'setting'; change: Partial<NetSetting> } | { type: 'fresh' };
function reduce(w: World, a: Action): World {
  switch (a.type) {
    case 'tick': return { ...w, state: runNet(w.state, w.setting, a.seconds) };
    // A page is opened again each time; the other two are switched on and off.
    case 'flow': return { ...w, state: a.kind !== 'page' && w.state.flows[a.kind] ? stopFlow(w.state, a.kind) : startFlow(w.state, w.setting, a.kind) };
    case 'setting': return { ...w, setting: { ...w.setting, ...a.change } };
    case 'fresh': return { setting: START_NET, state: carry(newNetState(), w.state) };
  }
}

const W = 800, H = 480, PC = 90, ROUTER = 250, SERVER = 712, Y = 190;
const COLORS: Record<FlowKind, string> = { page: '#3987e5', file: '#e8913a', video: '#2fae83' };

function box(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string) {
  g.fillStyle = fill; g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1.5; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, 10); g.fill(); g.stroke();
}
/** Packets keep to their side of the road: answers above, data below. */
function whereIs(p: Packet, set: NetSetting): [number, number] {
  const k = 1 - Math.max(0, p.left) / p.full;
  if (p.leg === 'up') {
    const gone = k * (set.distance + 0.35);
    return gone < 0.35 ? [PC + 45 + (gone / 0.35) * (ROUTER - PC - 45), Y - 13] : [ROUTER + ((gone - 0.35) / set.distance) * (SERVER - 40 - ROUTER), Y - 13];
  }
  return p.leg === 'down' ? [SERVER - 40 - k * (SERVER - 40 - ROUTER), Y + 13] : [ROUTER - k * (ROUTER - PC - 45), Y + 13];
}

function drawNet(g: CanvasRenderingContext2D, { state: s, setting }: World) {
  g.fillStyle = '#080c15'; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(ROUTER, Y - 26, SERVER - ROUTER, 52);
  const wide = 8 + setting.rate; g.fillRect(PC, Y - wide / 2 - 8, ROUTER - PC, wide + 16);
  g.fillStyle = 'rgba(255,255,255,0.6)'; g.font = '13px sans-serif'; g.textAlign = 'center';
  g.fillText(`${Math.round(setting.distance * 5000).toLocaleString()} km`, (ROUTER + SERVER) / 2, Y - 40);

  for (const p of s.packets) {
    const [x, y] = whereIs(p, setting);
    g.fillStyle = p.step === 'busy' ? '#f05448' : COLORS[p.flow];
    if (p.step === 'data') { g.fillRect(x - 6, y - 7, 12, 14); if (p.again) { g.strokeStyle = 'white'; g.lineWidth = 2; g.strokeRect(x - 7, y - 8, 14, 16); } }
    else { g.beginPath(); g.arc(x, y, p.step === 'ack' ? 3 : 7, 0, 7); g.fill(); }
  }
  for (const d of s.dropped) {
    const x = d.where === 'way' ? SERVER - 40 - d.x * (SERVER - 40 - ROUTER) : ROUTER + 46, age = (s.time - d.at) / 0.8;
    g.globalAlpha = 1 - age; g.strokeStyle = '#ff6f61'; g.lineWidth = 3; const y = Y + 13 + age * 40;
    g.beginPath(); g.moveTo(x - 6, y - 6); g.lineTo(x + 6, y + 6); g.moveTo(x + 6, y - 6); g.lineTo(x - 6, y + 6); g.stroke(); g.globalAlpha = 1;
  }

  // This computer, with what it is showing.
  box(g, PC, Y, 116, 84, '#141b28');
  const { page, video, file } = s.flows;
  g.font = '12px sans-serif';
  if (video) {
    g.fillStyle = video.playing ? '#1d5a4a' : '#20262f'; g.fillRect(PC - 50, Y - 34, 100, 56);
    g.fillStyle = 'white'; g.fillText(video.playing ? '▶ 재생 중' : '모으는 중', PC, Y - 2);
    g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(PC - 50, Y + 26, 100, 4); g.fillStyle = COLORS.video; g.fillRect(PC - 50, Y + 26, 100 * Math.min(1, Math.max(0, video.have - video.played * 3) / 30), 4);
  } else {
    const share = page ? page.have / 14 : s.page && s.page !== 'error' ? 1 : 0;
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(PC - 50, Y - 34, 100, 66);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    if (s.page === 'error') g.fillText('접속 오류', PC, Y + 3);
    else for (let i = 0; i < 6; i++) if (share * 6 > i) g.fillRect(PC - 42, Y - 27 + i * 9.5, i === 0 ? 45 : 84 - (i % 3) * 12, 5);
  }
  g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = '14px sans-serif'; g.fillText('내 컴퓨터', PC, Y + 66);
  if (file) g.fillText(`파일 ${file.have}조각 받음`, PC, Y + 90);

  // The router and its line.
  box(g, ROUTER, Y, 54, 62, '#1b2433');
  g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillText('공유기', ROUTER, Y - 44);
  for (let i = 0; i < QUEUE; i++) {
    const x = ROUTER - 27 + (i % 2) * 28, y = Y + 52 + Math.floor(i / 2) * 20, p = s.queue[i];
    g.fillStyle = p ? COLORS[p.flow] : 'rgba(255,255,255,0.06)'; g.fillRect(x, y, 24, 16);
  }
  g.fillStyle = s.queue.length >= QUEUE - 1 ? '#ffb454' : 'rgba(255,255,255,0.6)'; g.fillText(`줄 ${s.queue.length}/${QUEUE}`, ROUTER, Y + 212);

  // The server and the people before us.
  const busy = s.backlog / 30;
  box(g, SERVER, Y, 80, 104, `rgb(${27 + 150 * Math.min(1, busy)} 36 51)`);
  for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(SERVER - 30, Y - 42 + i * 22, 60, 15); g.fillStyle = busy > i / 4 ? '#ffb454' : '#5fce8f'; g.beginPath(); g.arc(SERVER + 22, Y - 34.5 + i * 22, 3.5, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillText('서버', SERVER, Y - 64);
  const people = Math.min(30, Math.round(s.backlog));
  for (let i = 0; i < people; i++) { g.fillStyle = '#cfd6e0'; g.beginPath(); g.arc(SERVER - 32 + (i % 6) * 13, Y + 74 + Math.floor(i / 6) * 14, 4.5, 0, 7); g.fill(); }
  g.fillText(people >= 30 ? '줄이 너무 길어 거절 중' : `먼저 온 요청 ${people}`, SERVER - 10, Y + 158);
}

/** Packets on their way between a computer and a server. */
export function NetLab({ scope }: { scope: LabScope }) {
  const [world, dispatch] = useReducer(reduce, undefined, (): World => ({ state: newNetState(), setting: START_NET }));
  const [speed, setSpeed] = useState(1);
  useTicks(speed, useCallback(seconds => dispatch({ type: 'tick', seconds }), []));
  const { state, setting } = world;
  const change = (c: Partial<NetSetting>) => dispatch({ type: 'setting', change: c });
  const idle = state.nextId === 1;
  return (
    <LabFrame scope={scope} sim={NET_SIM} goals={NET_GOALS} state={state} news={idle ? '' : fresh(state, 5) ?? netNews(state)}
      summary="웹 페이지, 파일, 영상의 패킷이 오가는 모습을 보며 지연, 대역폭, 손실, 혼잡이 속도를 어떻게 바꾸는지 확인했다."
      speeds={[3, '3배 빠르게']} speed={speed} onSpeed={setSpeed} onFresh={() => dispatch({ type: 'fresh' })}
      about="패킷 하나하나가 보이도록 아주 느리게, 적은 수로 보여 주는 모형이에요. 네모는 데이터, 작은 점은 확인 응답이고, 흰 테두리는 다시 보낸 패킷이에요. 실제 TCP에는 더 많은 규칙이 있어요."
      scene={<>
        <Scene w={W} h={H} cursor="cursor-default" label={`네트워크. 오가는 패킷 ${state.packets.length}개, 공유기의 줄 ${state.queue.length}개`} draw={g => drawNet(g, world)} />
        {idle && <p className="pointer-events-none absolute inset-x-0 bottom-14 mx-auto w-fit rounded-xl bg-black/70 px-4 py-2">오른쪽에서 웹 페이지를 열어 보세요.</p>}
      </>}
      side={<>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(FLOWS) as FlowKind[]).map(kind => <button key={kind} aria-pressed={Boolean(state.flows[kind])} onClick={() => dispatch({ type: 'flow', kind })} className={`${toggle(Boolean(state.flows[kind]))} !px-1 !text-center`}>{FLOWS[kind]}</button>)}
        </div>
        <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5">
          <Knob label="회선 속도" value={setting.rate} text={setting.rate < 8 ? '느림' : setting.rate < 20 ? '보통' : setting.rate < 28 ? '빠름' : '가장 빠름'} range={{ min: 3, max: 30, step: 1 }} onChange={rate => change({ rate })} />
          <Knob label="거리" value={setting.distance} text={`${Math.round(setting.distance * 5000).toLocaleString()} km`} range={{ min: 0.2, max: 1.8, step: 0.1 }} onChange={distance => change({ distance })} />
          <Knob label="사라지는 패킷" value={setting.loss * 100} text={`${Math.round(setting.loss * 100)}%`} range={{ min: 0, max: 20, step: 1 }} onChange={v => change({ loss: v / 100 })} />
          <Knob label="서버 접속자" value={setting.visitors} text={setting.visitors > 100 ? '한계 넘음' : setting.visitors > 80 ? '붐빔' : '여유'} range={{ min: 0, max: 200, step: 5 }} onChange={visitors => change({ visitors })} />
        </div>
        <div className="mt-6"><Strip name="받는 속도" value={`${(state.history.slice(-6).reduce((a, p) => a + p.rate, 0) / 6).toFixed(0)}/초`} points={state.history.map(p => p.rate)} color="#3987e5" /></div>
      </>} />
  );
}
