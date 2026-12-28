import { useCallback, useReducer, useState } from 'react';
import { average, CHANCE_GOALS, CHANCE_SIM, chanceNews, expected, newChanceState, pour, ROWS, runChance, setPin, START_CHANCE, sweep, type ChanceSetting, type ChanceState, type Pin } from '../../utils/simChance';
import { carry, fresh } from '../../utils/simLab';
import { Knob } from './Knob';
import { toggle } from './lab';
import { Invite, LabFrame, type LabScope } from './LabFrame';
import { Pick } from './Pick';
import { Scene, type Point } from './Scene';
import { useTicks } from './useTicks';

interface World { state: ChanceState; setting: ChanceSetting }
type Action = { type: 'tick'; seconds: number } | { type: 'pour'; count: number } | { type: 'pin'; at: Point; pin: Pin } | { type: 'right'; right: number } | { type: 'sweep' } | { type: 'fresh'; seed: number };
function reduce(w: World, a: Action): World {
  switch (a.type) {
    case 'tick': return { ...w, state: runChance(w.state, w.setting, a.seconds) };
    case 'pour': return { ...w, state: pour(w.state, w.setting, a.count) };
    case 'pin': {
      const row = Math.round((a.at.y - TOP) / ROW), place = Math.round((a.at.x - W / 2) / COL + row / 2), [x, y] = pinAt(row, place);
      return Math.hypot(a.at.x - x, a.at.y - y) < 13 ? { ...w, state: setPin(w.state, row, place, a.pin) } : w;
    }
    case 'right': return { ...w, setting: { right: a.right } };
    case 'sweep': return { ...w, state: sweep(w.state) };
    case 'fresh': return { setting: START_CHANCE, state: carry(newChanceState(a.seed), w.state) };
  }
}

const W = 800, H = 490, TOP = 34, ROW = 23, COL = 46, FLOOR = 470, PILE = 145;
const pinAt = (row: number, place: number): [number, number] => [W / 2 + (place - row / 2) * COL, TOP + row * ROW];

function drawPins(g: CanvasRenderingContext2D, { state: s, setting }: World) {
  g.fillStyle = '#0c0f18'; g.fillRect(0, 0, W, H);
  const should = expected(s, setting.right), top = Math.max(8, ...s.bins, ...(s.landed >= 40 ? should.map(p => p * s.landed) : []));
  g.textAlign = 'center'; g.font = '12px sans-serif';
  s.bins.forEach((n, i) => {
    const x = pinAt(ROWS, i)[0], h = (n / top) * PILE;
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x - 20, FLOOR - PILE, 40, PILE);
    g.fillStyle = '#3987e5'; g.fillRect(x - 20, FLOOR - h, 40, h);
    g.fillStyle = 'rgba(255,255,255,0.85)'; if (n) g.fillText(String(n), x, FLOOR - h - 5);
    g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillText(String(i), x, FLOOR + 14);
  });
  // Where the pile is heading, once there is enough of it to compare.
  if (s.landed >= 40) { g.strokeStyle = '#ffd98a'; g.lineWidth = 2; g.setLineDash([5, 5]); g.beginPath(); should.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](pinAt(ROWS, i)[0], FLOOR - ((p * s.landed) / top) * PILE)); g.stroke(); g.setLineDash([]); }
  for (let row = 0; row < ROWS; row++) for (let place = 0; place <= row; place++) {
    const [x, y] = pinAt(row, place), pin = s.set[`${row},${place}`];
    if (!pin) { g.fillStyle = '#aeb7c4'; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); continue; }
    const way = pin === 'right' ? 1 : -1;
    g.fillStyle = '#ffb454'; g.beginPath(); g.moveTo(x + 9 * way, y); g.lineTo(x - 6 * way, y - 8); g.lineTo(x - 6 * way, y + 8); g.fill();
  }
  for (const b of s.balls) {
    if (b.row === 0) { if (b.k > -0.6) { g.fillStyle = '#ff8f7a'; g.beginPath(); g.arc(W / 2, TOP - 26 + Math.max(0, b.k) * 18, 5, 0, 7); g.fill(); } continue; }
    // From the pin above, over its side, to the next one below.
    const [ax, ay] = pinAt(b.row - 1, b.from), [bx, by] = pinAt(b.row, b.to), k = Math.max(0, b.k);
    g.fillStyle = '#ff8f7a'; g.beginPath(); g.arc(ax + (bx - ax) * Math.min(1, k * 1.5), ay - 8 + (by - ay) * k * k, 5, 0, 7); g.fill();
  }
}

/** Balls that fall through pins and pile up. */
export function ChanceLab({ scope }: { scope: LabScope }) {
  const [world, dispatch] = useReducer(reduce, undefined, (): World => ({ state: newChanceState(), setting: START_CHANCE }));
  const [speed, setSpeed] = useState(1);
  const [pin, setPinKind] = useState<Pin>('left');
  const [pressed, setPressed] = useState(false);
  useTicks(speed, useCallback(seconds => dispatch({ type: 'tick', seconds }), []));
  const { state, setting } = world;
  return (
    <LabFrame scope={scope} sim={CHANCE_SIM} goals={CHANCE_GOALS} state={state} news={fresh(state, 8) ?? chanceNews(state)}
      summary="핀 사이로 공을 떨어뜨리며 우연이 쌓여 분포가 되는 모습과 기댓값, 큰 수의 법칙을 확인했다."
      speeds={[4, '4배 빠르게']} speed={speed} onSpeed={setSpeed} onFresh={() => dispatch({ type: 'fresh', seed: Math.floor(Math.random() * 1e6) + 1 })}
      about="핀마다 서로 상관없이 확률대로만 좌우가 정해지는 모형이에요. 노란 점선은 확률로 계산한 모양이에요. 실제 판에서는 공의 속도와 튕김도 영향을 줘요."
      scene={<>
        <Scene w={W} h={H} label={`핀 ${ROWS}줄. 쌓인 공 ${state.landed}개, 평균 ${average(state).toFixed(1)}번 칸`} draw={g => drawPins(g, world)}
          onDown={at => { setPressed(true); dispatch({ type: 'pin', at, pin }); }} onMove={at => { if (pressed) dispatch({ type: 'pin', at, pin }); }} onUp={() => setPressed(false)} />
        {state.nextId === 1 && state.waiting === 0 && Object.keys(state.set).length === 0 && <Invite>오른쪽에서 공을 떨어뜨려 보세요.</Invite>}
      </>}
      side={<>
        <div className="grid grid-cols-3 gap-2">
          {[10, 100, 1000].map(count => <button key={count} onClick={() => dispatch({ type: 'pour', count })} className={`${toggle(false)} !px-1 !text-center`}>공 {count.toLocaleString()}개</button>)}
        </div>
        <button onClick={() => dispatch({ type: 'sweep' })} disabled={state.landed + state.balls.length + state.waiting === 0} className={`mt-2 w-full ${toggle(false)} !text-center disabled:opacity-40`}>쌓인 공 비우기</button>
        <div className="mt-6"><Knob label="오른쪽으로 갈 확률" value={setting.right} text={`${setting.right}%`} range={{ min: 5, max: 95, step: 5 }} onChange={right => dispatch({ type: 'right', right })} /></div>
        <div className="mt-6"><Pick<Pin> label="핀을 누르면" value={pin} options={[['left', '늘 왼쪽'], ['right', '늘 오른쪽'], ['coin', '우연히']]} onPick={setPinKind} /></div>
      </>} />
  );
}
