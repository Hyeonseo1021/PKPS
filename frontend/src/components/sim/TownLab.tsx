import { useCallback, useEffect, useReducer, useRef, useState, type FormEvent } from 'react';
import { useAppStore } from '../../store/appStore';
import { API_BASE, profileHeaders } from '../../utils/api';
import { readApiResponse, requestErrorMessage } from '../../utils/apiError';
import { carry, fresh } from '../../utils/simLab';
import { answered, board, clockText, corrected, itemOf, newTownState, NO_ENGLISH, PEOPLE, PERSON_IDS, PLACES, runTown, sceneFor, spoken, TOWN_GOALS, TOWN_SIM, townNews, trainAt, unspoken, type Correction, type PersonId, type PlaceId, type TownReply, type TownState } from '../../utils/simTown';
import { ListenButton } from '../ListenButton';
import { quiet } from './lab';
import { Invite, LabFrame, type LabScope } from './LabFrame';
import { Scene } from './Scene';
import { useTicks } from './useTicks';

type Action = { type: 'tick'; seconds: number } | { type: 'spoken'; id: PersonId; said: string } | { type: 'unspoken'; id: PersonId; turn: number } | { type: 'answered'; id: PersonId; reply: TownReply } | { type: 'corrected'; id: PersonId; turn: number; correction: Correction } | { type: 'board' } | { type: 'fresh' };
function reduce(s: TownState, a: Action): TownState {
  switch (a.type) {
    case 'tick': return runTown(s, a.seconds);
    case 'spoken': return spoken(s, a.id, a.said);
    case 'unspoken': return unspoken(s, a.id, a.turn);
    case 'answered': return answered(s, a.id, a.reply);
    case 'corrected': return corrected(s, a.id, a.turn, a.correction);
    case 'board': return board(s);
    case 'fresh': return carry(newTownState(), s);
  }
}

const W = 800, H = 400, GROUND = 300;
/** Lily keeps a little to the side of whoever works where she is. */
const xOf = (s: TownState, id: PersonId) => (id === 'lily' ? s.lily.x + (s.lily.x > 180 ? 50 : 0) : PLACES[PEOPLE[id].at].x);

function drawStreet(g: CanvasRenderingContext2D, s: TownState, near: PersonId | null) {
  // The sky follows the clock.
  const evening = Math.max(0, Math.min(1, (s.clock - 17 * 60) / 180));
  const sky = g.createLinearGradient(0, 0, 0, GROUND); sky.addColorStop(0, `rgb(${58 - 40 * evening} ${104 - 80 * evening} ${160 - 100 * evening})`); sky.addColorStop(1, `rgb(${140 + 30 * evening} ${176 - 96 * evening} ${200 - 110 * evening})`);
  g.fillStyle = sky; g.fillRect(0, 0, W, GROUND);
  g.fillStyle = '#3b4048'; g.fillRect(0, GROUND, W, H - GROUND); g.fillStyle = '#565d68'; g.fillRect(0, GROUND, W, 34);
  g.fillStyle = '#4c8a4a'; g.fillRect(10, GROUND - 12, 180, 14);
  for (const x of [34, 160]) { g.fillStyle = '#5d4634'; g.fillRect(x - 5, GROUND - 60, 10, 50); g.fillStyle = '#3f7d45'; g.beginPath(); g.arc(x, GROUND - 84, 34, 0, 7); g.fill(); }
  const build = (at: PlaceId, w: number, h: number, wall: string, roof: string, sign: string) => {
    const x = PLACES[at].x;
    g.fillStyle = wall; g.fillRect(x - w / 2, GROUND - h, w, h); g.fillStyle = roof; g.fillRect(x - w / 2 - 6, GROUND - h - 14, w + 12, 16);
    g.fillStyle = evening > 0.4 ? '#ffdf8f' : '#a9c9de'; g.fillRect(x - w / 2 + 14, GROUND - 78, 44, 40); g.fillRect(x + w / 2 - 58, GROUND - 78, 44, 40);
    g.fillStyle = '#231f1c'; g.fillRect(x - 44, GROUND - h + 10, 88, 26); g.fillStyle = 'white'; g.font = 'bold 15px sans-serif'; g.textAlign = 'center'; g.fillText(sign, x, GROUND - h + 28);
  };
  build('cafe', 150, 140, '#8a5a44', '#5b372a', 'CAFÉ'); build('shop', 150, 150, '#49677d', '#2f4557', 'SHOP'); build('station', 190, 170, '#8c8374', '#554e45', 'STATION');
  const train = trainAt(s.clock);
  if (train) {
    const into = s.clock % 30, slide = into < 0.5 ? (0.5 - into) * 700 : into > 4.5 ? (into - 4.5) * 700 : 0;
    g.save(); g.translate(slide, 0); g.fillStyle = '#b5473c'; g.beginPath(); g.roundRect(560, 334, 230, 46, 10); g.fill();
    g.fillStyle = '#ffeccc'; for (let i = 0; i < 6; i++) g.fillRect(574 + i * 35, 342, 24, 15); g.fillStyle = 'white'; g.font = 'bold 13px sans-serif'; g.fillText(train.to === 'riverside' ? 'RIVERSIDE' : 'LAKESIDE', 675, 374); g.restore();
  }
  const COATS: Record<PersonId, string> = { lily: '#e2b93b', mia: '#d8705e', omar: '#5fae7c', reed: '#4a6fb5' };
  const figure = (x: number, y: number, coat: string, name: string) => {
    g.fillStyle = coat; g.beginPath(); g.roundRect(x - 11, y - 34, 22, 34, 8); g.fill(); g.fillStyle = '#efc9a4'; g.beginPath(); g.arc(x, y - 43, 11, 0, 7); g.fill();
    g.font = '13px sans-serif'; g.textAlign = 'center'; const w = g.measureText(name).width + 12; g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x - w / 2, y + 4, w, 18); g.fillStyle = 'white'; g.fillText(name, x, y + 17);
  };
  for (const id of PERSON_IDS) {
    const x = xOf(s, id);
    figure(x, GROUND + 10, COATS[id], PEOPLE[id].name);
    if (id === near) { figure(x - 38, GROUND + 18, '#f2f2f2', '나'); }
  }
  g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(12, 12, 64, 26); g.fillStyle = 'white'; g.font = 'bold 16px sans-serif'; g.textAlign = 'center'; g.fillText(clockText(s.clock), 44, 31);
}

/** A street of people who only speak English. */
export function TownLab({ scope }: { scope: LabScope }) {
  const profileId = useAppStore(s => s.profileId);
  const [state, dispatch] = useReducer(reduce, undefined, newTownState);
  const [speed, setSpeed] = useState(1);
  const [near, setNear] = useState<PersonId | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lines = useRef<HTMLOListElement>(null);
  // An answer that comes after "처음부터" belongs to the town before.
  const round = useRef(0);
  // Nobody is hurried: time waits while a sentence is written or answered.
  useTicks(busy || draft ? 0 : speed, useCallback(seconds => dispatch({ type: 'tick', seconds }), []));
  const talk = near ? state.talks[near] : [], count = talk.length, better = talk.reduce((n, t) => n + (t.better ? 1 : 0), 0);
  useEffect(() => { lines.current?.scrollTo({ top: lines.current.scrollHeight }); }, [near, count, busy, better]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const said = draft.trim(), id = near, asked = round.current;
    if (!id || !said || busy) return;
    const ask = (path: string, body: unknown) => fetch(`${API_BASE}/simulations/${path}`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify(body) });
    const turn = state.nextTurn, before = state.talks[id][state.talks[id].length - 1].text;
    dispatch({ type: 'spoken', id, said }); setDraft(''); setError('');
    if (!/[a-z]/i.test(said)) { dispatch({ type: 'answered', id, reply: NO_ENGLISH }); return; }
    setBusy(true);
    // First, because it is quick and a local model takes one request at a time. The talk goes on without it when it fails or takes long.
    const fixed = ask('correct', { before, said }).then(res => readApiResponse<Correction>(res, '')).then(correction => { if (asked === round.current) dispatch({ type: 'corrected', id, turn, correction }); }).catch(() => undefined);
    await Promise.race([fixed, new Promise(done => window.setTimeout(done, 4000))]);
    try {
      const reply = await readApiResponse<TownReply>(await ask('speak', { ...sceneFor(state, id), said }), '상대의 대답을 받지 못했어요.');
      if (asked === round.current) dispatch({ type: 'answered', id, reply });
    } catch (cause) {
      if (asked === round.current) { dispatch({ type: 'unspoken', id, turn }); setDraft(said); setError(requestErrorMessage(cause, '상대의 대답을 받지 못했어요. 백엔드와 AI 연결을 확인해 주세요.')); }
    }
    if (asked === round.current) setBusy(false);
  };
  const onFresh = () => { round.current++; dispatch({ type: 'fresh' }); setNear(null); setDraft(''); setError(''); setBusy(false); };
  const train = trainAt(state.clock);

  return (
    <LabFrame scope={scope} sim={TOWN_SIM} goals={TOWN_GOALS} state={state} news={fresh(state, 8) ?? townNews(state)}
      summary="영어만 통하는 마을에서 주문하고, 값을 깎고, 길을 알려 주며 말한 대로 일이 벌어지는 것을 겪었다."
      speeds={[4, '4배 빠르게']} speed={speed} onSpeed={setSpeed} onFresh={onFresh}
      about="마을 사람의 대답은 AI가 만들어서 어색하거나 틀릴 수 있어요. 물건, 돈, 기차 시간은 AI가 아니라 정해진 규칙대로 움직여요. 글을 쓰는 동안에는 시간이 멈춰요."
      scene={<>
        <Scene w={W} h={H} label={`거리. ${clockText(state.clock)}${near ? `, ${PEOPLE[near].name} 앞` : ''}`} draw={g => drawStreet(g, state, near)}
          onDown={p => { if (busy) return; const id = [...PERSON_IDS].sort((a, b) => Math.abs(xOf(state, a) - p.x) - Math.abs(xOf(state, b) - p.x))[0]; if (Math.abs(xOf(state, id) - p.x) < 95) { setNear(id); setError(''); } }} />
        {!near && <Invite high>말을 걸 사람을 눌러 보세요.</Invite>}
        <p className="mt-2 text-sm text-white/70">가진 돈 <span className="text-base text-white">${state.money}</span><span className="ml-5">가방 <span className="text-white">{state.bag.length ? state.bag.map(b => itemOf(b.from, b.id)?.ko).join(', ') : '비어 있음'}</span></span></p>
      </>}
      side={near ? <>
        <p className="text-lg">{PEOPLE[near].name} <span className="text-sm text-white/50">{PEOPLE[near].job}</span></p>
        <ol ref={lines} aria-live="polite" className="custom-scrollbar mt-3 h-64 space-y-3 overflow-y-auto pr-2 leading-7">
          {talk.map((t, i) => (
            <li key={t.id} className={t.who === 'me' ? 'text-right' : ''}>
              <span lang="en" className={`inline-block rounded-xl px-4 py-1.5 text-left ${t.who === 'me' ? 'bg-hologram-cyan/15' : 'bg-white/[0.08]'}`}>{t.text}</span>
              {t.better && <span className="mt-1 block text-sm leading-6 text-warning">이렇게도 말해 보세요. <span lang="en" className="text-white">{t.better}</span>{t.why && <span className="block text-white/50">{t.why}</span>}</span>}
              {t.who === 'them' && i === talk.length - 1 && <span className="mt-2 block"><ListenButton text={t.text} speechTag="en-US" /></span>}
            </li>
          ))}
          {busy && <li className="animate-pulse text-white/50">{PEOPLE[near].name}, 듣고 있어요…</li>}
        </ol>
        <form onSubmit={e => void send(e)} className="mt-3 flex gap-2">
          <input value={draft} onChange={e => setDraft(e.target.value)} maxLength={300} disabled={busy} lang="en" aria-label="영어로 말하기" placeholder="영어로 말해 보세요" autoComplete="off" className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/30 px-4 py-2.5 outline-none focus:border-hologram-cyan" />
          <button disabled={busy || !draft.trim()} className="rounded-xl bg-hologram-cyan px-4 text-black hover:bg-white disabled:opacity-40">말하기</button>
        </form>
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
        {near === 'reed' && train && <button onClick={() => dispatch({ type: 'board' })} className={`mt-2 !text-hologram-cyan ${quiet}`}>기차에 타기</button>}
      </> : <p className="leading-7 text-white/70">마을 사람들은 영어만 알아들어요. 짧고 서툰 영어도 괜찮아요. 말한 그대로 일이 벌어져요.</p>} />
  );
}
