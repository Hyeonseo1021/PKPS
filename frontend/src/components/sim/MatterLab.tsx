import { useCallback, useReducer, useState } from 'react';
import { carry, fresh } from '../../utils/simLab';
import { BOX, MATTER_GOALS, MATTER_SIM, matterNews, newMatterState, PARTICLES, PHASES, runMatter, START_MATTER, type MatterSetting, type MatterState } from '../../utils/simMatter';
import { Knob } from './Knob';
import { LabFrame, type LabScope } from './LabFrame';
import { Scene } from './Scene';
import { Strip } from './Strip';
import { useTicks } from './useTicks';

interface World { state: MatterState; setting: MatterSetting }
type Action = { type: 'tick'; seconds: number } | { type: 'setting'; change: Partial<MatterSetting> } | { type: 'fresh' };
function reduce(w: World, a: Action): World {
  switch (a.type) {
    case 'tick': return { ...w, state: runMatter(w.state, w.setting, a.seconds) };
    case 'setting': return { ...w, setting: { ...w.setting, ...a.change } };
    case 'fresh': return { setting: START_MATTER, state: carry(newMatterState(), w.state) };
  }
}

const UNIT = 25, PAD = 14, W = BOX.w * UNIT + PAD * 2, H = BOX.h * UNIT + PAD * 2 + 14;

function drawBox(g: CanvasRenderingContext2D, { state, setting }: World) {
  const floor = H - PAD, top = floor - state.lid * UNIT;
  g.fillStyle = '#070a12'; g.fillRect(0, 0, W, H);
  // The plate under the box glows with the heat asked for.
  const hot = setting.heat / 100;
  g.fillStyle = `rgb(${60 + 195 * hot} ${80 + 40 * hot} ${190 - 150 * hot})`; g.fillRect(PAD, floor, W - PAD * 2, 6);
  g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(PAD, top, W - PAD * 2, floor - top);
  g.fillStyle = '#5a6273'; g.fillRect(PAD, top - 10, W - PAD * 2, 10);
  g.fillStyle = '#434a58'; g.fillRect(W / 2 - 9, 0, 18, Math.max(0, top - 10));
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(PAD - 1, 0); g.lineTo(PAD - 1, floor); g.lineTo(W - PAD + 1, floor); g.lineTo(W - PAD + 1, 0); g.stroke();
  for (let i = 0; i < PARTICLES; i++) {
    g.fillStyle = i < PARTICLES / 2 ? '#3987e5' : '#e8913a';
    g.beginPath(); g.arc(PAD + state.p[i * 4] * UNIT, floor - state.p[i * 4 + 1] * UNIT, UNIT * 0.49, 0, 7); g.fill();
  }
}

/** A box of particles to heat, cool and squeeze. */
export function MatterLab({ scope }: { scope: LabScope }) {
  const [world, dispatch] = useReducer(reduce, undefined, (): World => ({ state: newMatterState(), setting: START_MATTER }));
  const [speed, setSpeed] = useState(1);
  useTicks(speed, useCallback(seconds => dispatch({ type: 'tick', seconds }), []));
  const { state, setting } = world;
  const change = (c: Partial<MatterSetting>) => dispatch({ type: 'setting', change: c });
  return (
    <LabFrame scope={scope} sim={MATTER_SIM} goals={MATTER_GOALS} state={state} news={fresh(state, 6) ?? matterNews(state)}
      summary="알갱이가 든 상자를 데우고 식히고 누르며 물질의 상태와 압력이 입자의 움직임에서 생기는 것을 확인했다."
      speeds={[3, '3배 빠르게']} speed={speed} onSpeed={setSpeed} onFresh={() => dispatch({ type: 'fresh' })}
      about="입자 160개를 평면에 놓은 모형이에요. 온도는 0에서 100까지의 눈금일 뿐 실제 섭씨온도가 아니고, 실제 물질에는 입자가 헤아릴 수 없이 많아요."
      scene={<Scene w={W} h={H} cursor="cursor-default" label={`알갱이 상자. 지금은 ${PHASES[state.seen]}`} draw={g => drawBox(g, world)} />}
      side={<>
        <p className="text-3xl">{PHASES[state.seen]}</p>
        <div className="mt-6 space-y-6">
          <Knob label="온도" value={setting.heat} text={`${setting.heat}`} range={{ min: 0, max: 100, step: 1 }} onChange={heat => change({ heat })} />
          <Knob label="뚜껑 높이" value={setting.lid} text={`${Math.round((setting.lid / BOX.h) * 100)}%`} range={{ min: 7, max: BOX.h, step: 0.5 }} onChange={lid => change({ lid })} />
        </div>
        <div className="mt-7"><Strip name="압력" value={(state.pressure * 100).toFixed(0)} points={state.history.map(p => p.pressure)} color="#e8913a" /></div>
      </>} />
  );
}
