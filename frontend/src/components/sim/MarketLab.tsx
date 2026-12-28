import { useCallback, useReducer, useState } from 'react';
import { carry, fresh } from '../../utils/simLab';
import { APPLES, CAP, changedMarket, closeStall, MARKET_GOALS, MARKET_SIM, marketNews, meanPrice, newMarketState, runMarket, spotAt, START_MARKET, STREET, TAX, type MarketSetting, type MarketState, type Rule } from '../../utils/simMarket';
import { Knob } from './Knob';
import { LabFrame, type LabScope } from './LabFrame';
import { Pick } from './Pick';
import { Scene, type Point } from './Scene';
import { Strip } from './Strip';
import { useTicks } from './useTicks';

interface World { state: MarketState; setting: MarketSetting }
type Action = { type: 'tick'; seconds: number } | { type: 'touch'; at: Point } | { type: 'setting'; change: Partial<MarketSetting> } | { type: 'fresh'; seed: number };
function reduce(w: World, a: Action): World {
  switch (a.type) {
    case 'tick': return { ...w, state: runMarket(w.state, w.setting, a.seconds) };
    case 'touch': {
      const hit = w.state.stalls.find(o => { const at = spotAt(o.spot); return Math.abs(at.x - a.at.x) < 2.3 && Math.abs(at.y - a.at.y) < 3; });
      return hit ? { ...w, state: closeStall(w.state, hit.spot) } : w;
    }
    case 'setting': return { setting: { ...w.setting, ...a.change }, state: a.change.rule ? changedMarket(w.state, w.setting) : w.state };
    case 'fresh': return { setting: START_MARKET, state: carry(newMarketState(a.seed), w.state) };
  }
}

const UNIT = 20, W = STREET.w * UNIT, H = STREET.h * UNIT;
const MOOD = { coming: '#cfd6e0', happy: '#5fce8f', dear: '#8b93a1', empty: '#ffb454' };

function drawStreet(g: CanvasRenderingContext2D, s: MarketState) {
  g.fillStyle = '#12141b'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#1b1e28'; g.fillRect(0, 8 * UNIT, W, 8 * UNIT);
  g.textAlign = 'center';
  for (let spot = 0; spot < 14; spot++) {
    const at = spotAt(spot), x = at.x * UNIT, y = at.y * UNIT, o = s.stalls.find(p => p.spot === spot);
    if (!o) { g.strokeStyle = 'rgba(255,255,255,0.1)'; g.lineWidth = 1; g.strokeRect(x - 40, y - 34, 80, 68); continue; }
    g.fillStyle = '#3a2c22'; g.fillRect(x - 40, y - 12, 80, 46);
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#e9e4da' : '#b5473c'; g.fillRect(x - 40 + i * 10, y - 34, 10, 20); }
    for (let i = 0; i < APPLES; i++) { g.fillStyle = i < o.apples ? '#dd4b3e' : 'rgba(255,255,255,0.08)'; g.beginPath(); g.arc(x - 27 + (i % 4) * 18, y - 3 + Math.floor(i / 4) * 12, 5, 0, 7); g.fill(); }
    g.fillStyle = 'white'; g.font = 'bold 13px sans-serif'; g.fillText(`${Math.round(o.price).toLocaleString()}원`, x, y + 29);
  }
  for (const c of s.customers) {
    const x = c.x * UNIT, y = c.y * UNIT;
    g.fillStyle = MOOD[c.mood]; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill();
    if (c.mood === 'happy') { g.fillStyle = '#dd4b3e'; g.beginPath(); g.arc(x + 7, y - 5, 4, 0, 7); g.fill(); }
  }
}

const KEY: [string, string][] = [['#5fce8f', '샀음'], ['#8b93a1', '비싸서 돌아감'], ['#ffb454', '다 팔려서 못 삼']];

/** A street of apple stalls. */
export function MarketLab({ scope }: { scope: LabScope }) {
  const [world, dispatch] = useReducer(reduce, undefined, (): World => ({ state: newMarketState(), setting: START_MARKET }));
  const [speed, setSpeed] = useState(1);
  useTicks(speed, useCallback(seconds => dispatch({ type: 'tick', seconds }), []));
  const { state, setting } = world;
  const change = (c: Partial<MarketSetting>) => dispatch({ type: 'setting', change: c });
  return (
    <LabFrame scope={scope} sim={MARKET_SIM} goals={MARKET_GOALS} state={state} news={fresh(state, 8) ?? marketNews(state)}
      summary="사과 시장을 지켜보고 규칙을 바꾸며 값이 어떻게 정해지고 경쟁, 가격 상한, 세금이 무엇을 바꾸는지 확인했다."
      speeds={[4, '4배 빠르게']} speed={speed} onSpeed={setSpeed} onFresh={() => dispatch({ type: 'fresh', seed: Math.floor(Math.random() * 1e6) + 1 })}
      about="모두가 같은 사과를 팔고 값만 보고 고르는 단순한 모형이에요. 실제 시장에서는 품질, 거리, 단골, 소문도 값을 바꿔요."
      scene={<>
        <Scene w={W} h={H} label={`시장. 가게 ${state.stalls.length}곳, 평균 ${Math.round(meanPrice(state))}원`} draw={g => drawStreet(g, state)} onDown={p => dispatch({ type: 'touch', at: { x: p.x / UNIT, y: p.y / UNIT } })} />
        <p className="mt-2 flex gap-5 text-sm text-white/65">{KEY.map(([color, name]) => <span key={name}><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />{name}</span>)}<span className="ml-auto text-white/50">가게를 누르면 문을 닫아요</span></p>
      </>}
      side={<>
        <div className="flex gap-6">
          <Knob label="손님 주머니" value={setting.purse} text={setting.purse === 100 ? '평소' : setting.purse > 100 ? '두둑함' : '얇음'} range={{ min: 50, max: 200, step: 10 }} onChange={purse => change({ purse })} />
          <Knob label="재료값" value={setting.cost} text={`${setting.cost}원`} range={{ min: 200, max: 1000, step: 50 }} onChange={cost => change({ cost })} />
        </div>
        <div className="mt-6"><Pick<Rule> label="정부" value={setting.rule} options={[['none', '가만히'], ['cap', `${CAP}원까지만`], ['tax', `세금 ${TAX}원`]]} onPick={rule => change({ rule })} /></div>
        <div className="mt-6 space-y-2">
          <Strip name="평균 값" value={`${Math.round(meanPrice(state)).toLocaleString()}원`} points={state.days.map(d => d.price)} color="#e8913a" room={60} />
          <Strip name="하루 판매" value={`${state.days[state.days.length - 1]?.sold ?? 0}개`} points={state.days.map(d => d.sold)} color="#5fce8f" room={60} />
          <Strip name="가게" value={`${state.stalls.length}곳`} points={state.days.map(d => d.stalls)} color="#cfd6e0" room={60} />
        </div>
      </>} />
  );
}
