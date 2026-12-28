import { useCallback, useReducer, useState } from 'react';
import { CITY, HISTORY_GOALS, HISTORY_SIM, historyNews, LAND, newHistoryState, people, realms, runHistory, SKILLS, skillsOf, START_HISTORY, touchLand, YEARS, type Ground, type HistorySetting, type HistoryState, type Tool } from '../../utils/simHistory';
import { carry, fresh } from '../../utils/simLab';
import { Knob } from './Knob';
import { toggle } from './lab';
import { Invite, LabFrame, type LabScope } from './LabFrame';
import { Scene, type Point } from './Scene';
import { Strip } from './Strip';
import { useTicks } from './useTicks';

interface World { state: HistoryState; setting: HistorySetting }
type Action = { type: 'tick'; seconds: number } | { type: 'touch'; tool: Tool; at: Point } | { type: 'rain'; rain: number } | { type: 'fresh'; seed: number };
function reduce(w: World, a: Action): World {
  switch (a.type) {
    case 'tick': return w.state.begun ? { ...w, state: runHistory(w.state, w.setting, a.seconds) } : w;
    case 'touch': return { ...w, state: touchLand(w.state, a.tool, a.at.x / UNIT, a.at.y / UNIT) };
    case 'rain': return { ...w, setting: { rain: a.rain } };
    case 'fresh': return { setting: START_HISTORY, state: carry(newHistoryState(a.seed), w.state) };
  }
}

const UNIT = 20, W = LAND.w * UNIT, H = LAND.h * UNIT;
const EARTH: Record<Ground, [number, number, number]> = { plain: [62, 88, 50], river: [58, 118, 176], hill: [96, 86, 78], dry: [128, 108, 70], sea: [22, 50, 84] };
const TINTS = ['#ff8f7a', '#ffd166', '#c79bff', '#7fe0d2', '#ff9ed2', '#a8e05f', '#8fb8ff', '#f0f0f0'];

function drawLand(g: CanvasRenderingContext2D, { state: s, setting }: World) {
  const dry = Math.max(0, 1 - setting.rain / 100);
  for (let y = 0; y < LAND.h; y++) for (let x = 0; x < LAND.w; x++) {
    const i = y * LAND.w + x, kind = s.ground[i], [r, gr, b] = EARTH[kind], tired = kind === 'plain' ? 1 - s.soil[i] : 0;
    // Worn and dry fields turn brown.
    const pale = kind === 'plain' ? Math.min(1, tired * 0.9 + dry * 0.9) : 0;
    g.fillStyle = `rgb(${r + pale * 62} ${gr + pale * 8} ${b + pale * 16})`; g.fillRect(x * UNIT, y * UNIT, UNIT + 0.5, UNIT + 0.5);
    if (kind === 'hill') { g.fillStyle = 'rgba(255,255,255,0.16)'; g.beginPath(); g.moveTo(x * UNIT + 3, y * UNIT + 16); g.lineTo(x * UNIT + 10, y * UNIT + 4); g.lineTo(x * UNIT + 17, y * UNIT + 16); g.fill(); }
  }
  const at = (id: number) => s.towns.find(t => t.id === id);
  for (const [i, j] of s.roads) {
    const a = at(i), b = at(j); if (!a || !b) continue;
    g.strokeStyle = a.realm === b.realm ? 'rgba(255,240,210,0.3)' : 'rgba(255,240,210,0.55)'; g.lineWidth = 1.5; g.setLineDash(a.realm === b.realm ? [] : [4, 4]);
    g.beginPath(); g.moveTo(a.x * UNIT, a.y * UNIT); g.lineTo(b.x * UNIT, b.y * UNIT); g.stroke();
  }
  g.setLineDash([]);
  for (const f of s.fights) { g.strokeStyle = `rgba(255,70,50,${1 - (s.time - f.at) / 1.2})`; g.lineWidth = 4; g.beginPath(); g.moveTo(f.fx * UNIT, f.fy * UNIT); g.lineTo(f.x * UNIT, f.y * UNIT); g.stroke(); }
  for (const t of s.towns) {
    const x = t.x * UNIT, y = t.y * UNIT, r = 4 + Math.sqrt(t.people) * 0.22, tint = TINTS[t.realm % TINTS.length];
    g.fillStyle = tint; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 1.5;
    if (t.people >= CITY) { g.fillRect(x - r, y - r * 0.7, r * 2, r * 1.5); g.strokeRect(x - r, y - r * 0.7, r * 2, r * 1.5); for (const dx of [-r, -r / 4, r / 2]) { g.fillRect(x + dx, y - r * 1.1, r / 2, r * 0.5); } }
    else { g.beginPath(); g.moveTo(x - r, y); g.lineTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x + r, y + r * 0.8); g.lineTo(x - r, y + r * 0.8); g.closePath(); g.fill(); g.stroke(); }
    if (t.fed < 0.97) { g.fillStyle = '#ff5a48'; g.beginPath(); g.arc(x + r, y - r, 3, 0, 7); g.fill(); }
  }
}

const TOOLS: [Tool, string][] = [['settle', '사람들'], ['river', '강'], ['hill', '산'], ['plain', '들판']];

/** A land to settle and reshape while the centuries go by. */
export function HistoryLab({ scope }: { scope: LabScope }) {
  const [world, dispatch] = useReducer(reduce, undefined, (): World => ({ state: newHistoryState(), setting: START_HISTORY }));
  const [speed, setSpeed] = useState(1);
  const [tool, setTool] = useState<Tool>('settle');
  const [pressed, setPressed] = useState(false);
  useTicks(speed, useCallback(seconds => dispatch({ type: 'tick', seconds }), []));
  const { state, setting } = world, skills = skillsOf(state), count = people(state), lands = realms(state);
  return (
    <LabFrame scope={scope} sim={HISTORY_SIM} goals={HISTORY_GOALS} state={state} news={fresh(state, 5) ?? historyNews(state)}
      summary="빈 땅에 사람을 정착시키고 강, 산, 비를 바꾸며 도시와 나라가 생기고 무너지는 까닭을 확인했다."
      speeds={[3, '3배 빠르게']} speed={speed} onSpeed={setSpeed} onFresh={() => dispatch({ type: 'fresh', seed: Math.floor(Math.random() * 1e6) + 1 })}
      about="실제 지도나 특정한 나라가 아니라, 식량과 땅과 이웃만으로 움직이는 단순한 모형이에요. 실제 역사에는 종교, 제도, 병, 뛰어난 사람과 우연도 크게 작용했어요."
      scene={<>
        <Scene w={W} h={H} cursor="cursor-crosshair" label={`땅. 마을 ${state.towns.length}곳, 나라 ${lands}곳`} draw={g => drawLand(g, world)}
          onDown={at => { setPressed(true); dispatch({ type: 'touch', tool, at }); }} onMove={at => { if (pressed && tool !== 'settle') dispatch({ type: 'touch', tool, at }); }} onUp={() => setPressed(false)} />
        {!state.begun && <Invite>사람들이 자리 잡을 곳을 눌러 보세요.</Invite>}
        <p className="mt-2 flex gap-5 text-sm text-white/65"><span>집은 마을, 성은 도시, 색은 나라예요.</span><span><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#ff5a48]" />굶주림</span></p>
      </>}
      side={<>
        <div className="grid grid-cols-4 gap-2" role="group" aria-label="놓을 것">
          {TOOLS.map(([id, name]) => <button key={id} aria-pressed={tool === id} onClick={() => setTool(id)} className={`${toggle(tool === id)} !px-1 !text-center`}>{name}</button>)}
        </div>
        <div className="mt-6"><Knob label="비" value={setting.rain} text={setting.rain < 60 ? '가뭄' : setting.rain < 90 ? '적음' : setting.rain <= 110 ? '알맞음' : '많음'} range={{ min: 20, max: 130, step: 5 }} onChange={rain => dispatch({ type: 'rain', rain })} /></div>
        <p className="mt-6 text-xl tabular-nums">{Math.floor(state.time * YEARS).toLocaleString()}년째 <span className="text-base text-white/60">나라 {lands}곳</span></p>
        <p className="mt-1 text-sm text-white/65">{skills.length ? skills.map(k => SKILLS[k]).join(', ') : '아직 새로 찾아낸 기술이 없어요.'}</p>
        <div className="mt-4 space-y-2">
          <Strip name="사람" value={`${Math.round(count).toLocaleString()}명`} points={state.history.map(p => p.people)} color="#ffd166" room={160} />
          <Strip name="마을" value={`${state.towns.length}곳`} points={state.history.map(p => p.towns)} color="#cfd6e0" room={160} />
        </div>
      </>} />
  );
}
